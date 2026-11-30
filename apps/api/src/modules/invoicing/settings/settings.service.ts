import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import type { InvoiceKind, InvoicingSettings, InvoicingSettingsInput } from '@sanhuu/shared';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { LEDGER_INITIALIZED, type LedgerInitializedEvent } from '../../../common/events';
import { DbService, type Tx } from '../../../db/db.service';
import { accounts, invoicingSettings } from '../../../db/schema';
import { assertAccounts, companyIsVatPayer } from '../invoicing.common';

type SettingsRow = typeof invoicingSettings.$inferSelect;
type SettingsKey = Exclude<keyof SettingsRow, 'companyId' | 'updatedAt'>;

/** Стандарт дансны төлөвлөгөөний (seed/mn-chart-of-accounts.json) кодоор анхдагч тохиргоо */
export const DEFAULT_SETTINGS_CODES: Record<SettingsKey, string> = {
  arAccountId: '1201',
  apAccountId: '3101',
  outputVatAccountId: '3301',
  inputVatAccountId: '1301',
  defaultRevenueAccountId: '6101',
  defaultExpenseAccountId: '7319',
};

const KEYS = Object.keys(DEFAULT_SETTINGS_CODES) as SettingsKey[];


@Injectable()
export class InvoicingSettingsService {
  private readonly logger = new Logger(InvoicingSettingsService.name);

  constructor(private readonly dbs: DbService) {}

  /** Компани үүсэхэд (ledger-ийн данс үүссэний дараа) анхдагч тохиргоо. Алдааг дээш дамжуулна. */
  @OnEvent(LEDGER_INITIALIZED, { promisify: true, suppressErrors: false })
  async handleLedgerInitialized(event: LedgerInitializedEvent): Promise<void> {
    await this.dbs.withTenant(event.companyId, (tx) => this.ensure(tx, event.companyId));
    this.logger.log(`Invoicing settings seeded for company ${event.companyId}`);
  }

  get(companyId: string): Promise<InvoicingSettings> {
    return this.dbs.withTenant(companyId, async (tx) => this.toDto(tx, companyId, await this.ensure(tx, companyId)));
  }

  update(companyId: string, input: InvoicingSettingsInput): Promise<InvoicingSettings> {
    return this.dbs.withTenant(companyId, async (tx) => {
      await assertAccounts(tx, companyId, [
        { accountId: input.arAccountId, label: 'Авлагын данс', types: ['asset'], noCashBank: true },
        { accountId: input.apAccountId, label: 'Өглөгийн данс', types: ['liability'], noCashBank: true },
        { accountId: input.outputVatAccountId, label: 'НӨАТ-ын өглөгийн данс', types: ['liability'] },
        { accountId: input.inputVatAccountId, label: 'НӨАТ-ын авлагын данс', types: ['asset'], noCashBank: true },
        ...(input.defaultRevenueAccountId
          ? [{ accountId: input.defaultRevenueAccountId, label: 'Орлогын анхдагч данс', types: ['revenue' as const] }]
          : []),
        ...(input.defaultExpenseAccountId
          ? [{ accountId: input.defaultExpenseAccountId, label: 'Зардлын анхдагч данс', types: ['expense' as const, 'asset' as const], noCashBank: true }]
          : []),
      ]);
      if (input.arAccountId === input.inputVatAccountId) {
        throw new BadRequestException('Авлагын данс болон НӨАТ-ын авлагын данс ижил байж болохгүй');
      }
      if (input.apAccountId === input.outputVatAccountId) {
        throw new BadRequestException('Өглөгийн данс болон НӨАТ-ын өглөгийн данс ижил байж болохгүй');
      }
      await this.ensure(tx, companyId);
      const [row] = await tx
        .update(invoicingSettings)
        .set({ ...input, updatedAt: new Date() })
        .where(eq(invoicingSettings.companyId, companyId))
        .returning();
      return this.toDto(tx, companyId, row);
    });
  }

  /** Тохиргооны мөр (байхгүй бол стандарт кодоор үүсгэнэ — idempotent) */
  async ensure(tx: Tx, companyId: string): Promise<SettingsRow> {
    const [existing] = await tx.select().from(invoicingSettings).where(eq(invoicingSettings.companyId, companyId));
    if (existing) return existing;
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`invoicing.settings:${companyId}`}))`);
    const rows = await tx
      .select({ id: accounts.id, code: accounts.code, isGroup: accounts.isGroup, isActive: accounts.isActive })
      .from(accounts)
      .where(and(eq(accounts.companyId, companyId), inArray(accounts.code, Object.values(DEFAULT_SETTINGS_CODES))));
    const byCode = new Map(rows.filter((r) => !r.isGroup && r.isActive).map((r) => [r.code, r.id]));
    const values = Object.fromEntries(KEYS.map((k) => [k, byCode.get(DEFAULT_SETTINGS_CODES[k]) ?? null])) as Record<SettingsKey, string | null>;
    await tx.insert(invoicingSettings).values({ companyId, ...values }).onConflictDoNothing();
    const [row] = await tx.select().from(invoicingSettings).where(eq(invoicingSettings.companyId, companyId));
    return row;
  }

  /** Батлахад хэрэгтэй авлага/өглөг + НӨАТ-ын данс (тохируулаагүй бол 400) */
  async postingAccounts(tx: Tx, companyId: string, kind: InvoiceKind): Promise<{ partyAccountId: string; vatAccountId: string | null }> {
    const s = await this.ensure(tx, companyId);
    const party = kind === 'sales' ? s.arAccountId : s.apAccountId;
    const vat = kind === 'sales' ? s.outputVatAccountId : s.inputVatAccountId;
    if (!party) {
      throw new BadRequestException(`Нэхэмжлэхийн тохиргоонд ${kind === 'sales' ? 'авлагын' : 'өглөгийн'} данс тохируулаагүй байна`);
    }
    return { partyAccountId: party, vatAccountId: vat };
  }

  private async toDto(tx: Tx, companyId: string, row: SettingsRow): Promise<InvoicingSettings> {
    const ids = KEYS.map((k) => row[k]).filter((x): x is string => !!x);
    const accs = ids.length
      ? await tx
          .select({ id: accounts.id, code: accounts.code, name: accounts.name })
          .from(accounts)
          .where(and(eq(accounts.companyId, companyId), inArray(accounts.id, ids)))
      : [];
    const byId = new Map(accs.map((a) => [a.id, a]));
    const ref = (id: string | null) => (id ? (byId.get(id) ?? null) : null);
    return {
      arAccount: ref(row.arAccountId),
      apAccount: ref(row.apAccountId),
      outputVatAccount: ref(row.outputVatAccountId),
      inputVatAccount: ref(row.inputVatAccountId),
      defaultRevenueAccount: ref(row.defaultRevenueAccountId),
      defaultExpenseAccount: ref(row.defaultExpenseAccountId),
      companyIsVatPayer: await companyIsVatPayer(tx, companyId),
    };
  }
}
