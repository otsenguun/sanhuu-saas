import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  type BankRule,
  type BankRuleInput,
  type BankStatementImport,
  BankStatementImportProfile,
  type BankStatementImportInput,
  type BankStatementImportResult,
  type BankStatementLine,
  type BankStatementLineQuery,
  type BankStatementSuggestion,
  type BulkPostResult,
  type Paginated,
  type PostBankStatementLineInput,
} from '@sanhuu/shared';
import Decimal from 'decimal.js';
import { and, asc, count, desc, eq, gte, ilike, inArray, lte, or, sql } from 'drizzle-orm';
import { DbService, type Tx } from '../../../db/db.service';
import {
  accounts,
  bankRules,
  bankStatementImports,
  bankStatementLines,
  cashBankAccounts,
  cashDocuments,
  journalLines,
  partners,
  transactionTemplates,
  users,
} from '../../../db/schema';
import { queryItems } from '../../arap/arap.queries';
import { SettlementService } from '../../arap/settlement.service';
import { assertDate } from '../../ledger/ledger.common';
import { escapeLike } from '../../partners/partners.common';
import { DocumentsService } from '../documents/documents.service';
import { assertCounterAccount } from '../treasury.common';
import { lineHash, matchPartner, matchRule, type PartnerCandidate, type RuleCandidate } from './bank-matching';

type LineRow = typeof bankStatementLines.$inferSelect;
type DocInfo = { id: string; number: string | null; status: 'draft' | 'posted' | 'cancelled' };
type AccInfo = { id: string; code: string; name: string };

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ulaanbaatar' }).format(new Date());
const CHUNK = 500;

@Injectable()
export class BankStatementsService {
  constructor(
    private readonly dbs: DbService,
    private readonly documents: DocumentsService,
    private readonly settlements: SettlementService,
  ) {}

  // ---------------------------------------------------------------- import profile

  async getProfile(companyId: string, accountId: string): Promise<BankStatementImportProfile | null> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const acc = await this.findAccount(tx, companyId, accountId);
      if (acc.importProfile == null) return null;
      const r = BankStatementImportProfile.safeParse(acc.importProfile);
      return r.success ? r.data : null;
    });
  }

  async putProfile(
    companyId: string,
    accountId: string,
    input: BankStatementImportProfile,
  ): Promise<BankStatementImportProfile> {
    if (input.amountMode === 'signed' && input.amountColumn == null) {
      throw new BadRequestException('Дүнгийн багана сонгоно уу');
    }
    if (input.amountMode === 'split' && (input.creditColumn == null || input.debitColumn == null)) {
      throw new BadRequestException('Орлого ба зарлагын баганыг сонгоно уу');
    }
    return this.dbs.withTenant(companyId, async (tx) => {
      await this.findAccount(tx, companyId, accountId);
      await tx
        .update(cashBankAccounts)
        .set({ importProfile: input, updatedAt: new Date() })
        .where(and(eq(cashBankAccounts.companyId, companyId), eq(cashBankAccounts.id, accountId)));
      return input;
    });
  }

  // ---------------------------------------------------------------- import

  async import(companyId: string, userId: string, input: BankStatementImportInput): Promise<BankStatementImportResult> {
    for (const l of input.lines) assertDate(l.date);
    return this.dbs.withTenant(companyId, async (tx) => {
      const [acc] = await tx
        .select({ cba: cashBankAccounts, currency: accounts.currency })
        .from(cashBankAccounts)
        .innerJoin(accounts, and(eq(accounts.companyId, companyId), eq(accounts.id, cashBankAccounts.accountId)))
        .where(and(eq(cashBankAccounts.companyId, companyId), eq(cashBankAccounts.id, input.cashBankAccountId)));
      if (!acc) throw new NotFoundException('Харилцах данс олдсонгүй');
      if (acc.cba.kind !== 'bank') throw new BadRequestException('Хуулга зөвхөн харилцах дансанд импортлогдоно (касс биш)');
      if (!acc.cba.isActive) throw new BadRequestException('Харилцах данс идэвхгүй байна');
      if (acc.currency) {
        throw new BadRequestException('Одоогоор зөвхөн төгрөгийн харилцах дансны хуулга импортлох боломжтой');
      }

      const [imp] = await tx
        .insert(bankStatementImports)
        .values({
          companyId,
          cashBankAccountId: input.cashBankAccountId,
          fileName: input.fileName.trim(),
          createdBy: userId,
        })
        .returning({ id: bankStatementImports.id });

      const values = input.lines.map((l) => {
        const description = l.description.trim();
        const reference = l.reference?.trim() || null;
        return {
          companyId,
          importId: imp.id,
          cashBankAccountId: input.cashBankAccountId,
          date: l.date,
          amount: new Decimal(l.amount).toFixed(2),
          description,
          reference,
          counterpartyName: l.counterpartyName?.trim() || null,
          counterpartyAccount: l.counterpartyAccount?.trim() || null,
          hash: lineHash({ accountId: input.cashBankAccountId, date: l.date, amount: l.amount, description, reference }),
        };
      });
      let created = 0;
      for (let i = 0; i < values.length; i += CHUNK) {
        const ins = await tx
          .insert(bankStatementLines)
          .values(values.slice(i, i + CHUNK))
          .onConflictDoNothing({
            target: [bankStatementLines.companyId, bankStatementLines.cashBankAccountId, bankStatementLines.hash],
          })
          .returning({ id: bankStatementLines.id });
        created += ins.length;
      }
      const duplicates = values.length - created;
      await tx
        .update(bankStatementImports)
        .set({ lineCount: created, duplicateCount: duplicates })
        .where(and(eq(bankStatementImports.companyId, companyId), eq(bankStatementImports.id, imp.id)));
      return { importId: imp.id, created, duplicates };
    });
  }

  listImports(companyId: string, cashBankAccountId?: string): Promise<BankStatementImport[]> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const rows = await tx
        .select({ i: bankStatementImports, userName: users.fullName })
        .from(bankStatementImports)
        .leftJoin(users, eq(users.id, bankStatementImports.createdBy))
        .where(
          and(
            eq(bankStatementImports.companyId, companyId),
            cashBankAccountId ? eq(bankStatementImports.cashBankAccountId, cashBankAccountId) : undefined,
          ),
        )
        .orderBy(desc(bankStatementImports.createdAt), desc(bankStatementImports.id));
      return rows.map((r) => ({
        id: r.i.id,
        cashBankAccountId: r.i.cashBankAccountId,
        fileName: r.i.fileName,
        lineCount: r.i.lineCount,
        duplicateCount: r.i.duplicateCount,
        createdAt: r.i.createdAt.toISOString(),
        createdByName: r.userName ?? null,
      }));
    });
  }

  // ---------------------------------------------------------------- lines

  listLines(companyId: string, q: BankStatementLineQuery): Promise<Paginated<BankStatementLine>> {
    if (q.from) assertDate(q.from, 'Эхлэх огноо');
    if (q.to) assertDate(q.to, 'Дуусах огноо');
    const page = q.page ?? 1;
    const pageSize = q.pageSize ?? 50;
    const search = q.search?.trim();
    const pattern = search ? `%${escapeLike(search)}%` : undefined;
    return this.dbs.withTenant(companyId, async (tx) => {
      const where = and(
        eq(bankStatementLines.companyId, companyId),
        eq(bankStatementLines.cashBankAccountId, q.cashBankAccountId),
        q.status ? eq(bankStatementLines.status, q.status) : undefined,
        q.from ? gte(bankStatementLines.date, q.from) : undefined,
        q.to ? lte(bankStatementLines.date, q.to) : undefined,
        pattern
          ? or(
              ilike(bankStatementLines.description, pattern),
              ilike(bankStatementLines.counterpartyName, pattern),
              ilike(bankStatementLines.counterpartyAccount, pattern),
              ilike(bankStatementLines.reference, pattern),
            )
          : undefined,
      );
      const [{ total }] = await tx.select({ total: count() }).from(bankStatementLines).where(where);
      const rows = await tx
        .select()
        .from(bankStatementLines)
        .where(where)
        .orderBy(asc(bankStatementLines.date), asc(bankStatementLines.createdAt), asc(bankStatementLines.id))
        .limit(pageSize)
        .offset((page - 1) * pageSize);
      return { items: await this.toDtos(tx, companyId, rows), total, page, pageSize };
    });
  }

  // ---------------------------------------------------------------- post / ignore / restore

  postLine(companyId: string, userId: string, id: string, input: PostBankStatementLineInput): Promise<BankStatementLine> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const line = await this.lock(tx, companyId, id);
      if (line.status === 'posted') throw new ConflictException('Мөр аль хэдийн бүртгэгдсэн байна');
      const amount = new Decimal(line.amount);
      const receipt = amount.gt(0);
      const abs = amount.abs();

      const doc = await this.documents.createIn(tx, companyId, userId, {
        type: receipt ? 'receipt' : 'payment',
        cashBankAccountId: line.cashBankAccountId,
        date: line.date,
        templateId: input.templateId,
        counterAccountId: input.counterAccountId,
        partnerId: input.partnerId,
        amount: abs.toFixed(2),
        description: input.description,
        personName: line.counterpartyName?.slice(0, 200) ?? null,
      });
      const posted = await this.documents.postIn(tx, companyId, doc.id, userId);

      if (input.settleLineId) {
        await this.settle(tx, companyId, userId, {
          settleLineId: input.settleLineId,
          partnerId: input.partnerId!,
          counterAccountId: input.counterAccountId,
          entryId: posted.journalEntryId!,
          receipt,
          abs,
        });
      }

      // Сурах: харилцагчийн банкны дансны жагсаалтад нэмнэ
      const acc = line.counterpartyAccount?.trim();
      if (input.partnerId && acc) {
        await tx
          .update(partners)
          .set({ bankAccounts: sql`array_append(${partners.bankAccounts}, ${acc})`, updatedAt: new Date() })
          .where(
            and(
              eq(partners.companyId, companyId),
              eq(partners.id, input.partnerId),
              sql`not (${acc} = any(${partners.bankAccounts}))`,
              sql`coalesce(array_length(${partners.bankAccounts}, 1), 0) < 20`,
            ),
          );
      }

      await this.setStatus(tx, companyId, id, 'posted', doc.id);
      return this.loadOne(tx, companyId, id);
    });
  }

  ignoreLine(companyId: string, id: string): Promise<BankStatementLine> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const line = await this.lock(tx, companyId, id);
      if (line.status !== 'new') throw new ConflictException('Зөвхөн шинэ мөрийг алгасах боломжтой');
      await this.setStatus(tx, companyId, id, 'ignored', null);
      return this.loadOne(tx, companyId, id);
    });
  }

  restoreLine(companyId: string, id: string): Promise<BankStatementLine> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const line = await this.lock(tx, companyId, id);
      if (line.status === 'ignored') {
        await this.setStatus(tx, companyId, id, 'new', null);
      } else if (line.status === 'posted') {
        const [doc] = line.cashDocumentId
          ? await tx
              .select({ status: cashDocuments.status })
              .from(cashDocuments)
              .where(and(eq(cashDocuments.companyId, companyId), eq(cashDocuments.id, line.cashDocumentId)))
          : [];
        if (doc?.status !== 'cancelled') {
          throw new ConflictException('Бүртгэсэн мөрийн мөнгөн баримтыг эхлээд цуцлана уу');
        }
        await this.setStatus(tx, companyId, id, 'new', null);
      } else {
        throw new ConflictException('Мөр шинэ төлөвтэй байна');
      }
      return this.loadOne(tx, companyId, id);
    });
  }

  async postSuggested(companyId: string, userId: string, ids: string[]): Promise<BulkPostResult> {
    const unique = [...new Set(ids)];
    const plans = await this.dbs.withTenant(companyId, async (tx) => {
      const rows = await tx
        .select()
        .from(bankStatementLines)
        .where(and(eq(bankStatementLines.companyId, companyId), inArray(bankStatementLines.id, unique)));
      const news = rows.filter((r) => r.status === 'new');
      return { rows: new Map(rows.map((r) => [r.id, r])), sugg: await this.suggest(tx, companyId, news) };
    });
    const skipped: BulkPostResult['skipped'] = [];
    let posted = 0;
    for (const id of unique) {
      const line = plans.rows.get(id);
      if (!line) {
        skipped.push({ id, reason: 'Мөр олдсонгүй' });
        continue;
      }
      if (line.status !== 'new') {
        skipped.push({ id, reason: 'Мөр шинэ төлөвтэй биш' });
        continue;
      }
      const s = plans.sugg.get(id);
      if (!s || s.confidence !== 'high') {
        skipped.push({ id, reason: 'Санал найдвартай (high) биш' });
        continue;
      }
      if (!s.counterAccount) {
        skipped.push({ id, reason: 'Харьцсан данс тодорхойгүй' });
        continue;
      }
      try {
        await this.postLine(companyId, userId, id, {
          templateId: s.templateId,
          counterAccountId: s.counterAccount.id,
          partnerId: s.partner?.id ?? null,
          description: (line.description.trim() || line.counterpartyName?.trim() || 'Банкны гүйлгээ').slice(0, 500),
          settleLineId: s.openItem?.lineId ?? null,
        });
        posted++;
      } catch (e) {
        const msg = (e as { response?: { message?: string | string[] } }).response?.message ?? (e as Error).message;
        skipped.push({ id, reason: Array.isArray(msg) ? msg.join('; ') : String(msg) });
      }
    }
    return { posted, skipped };
  }

  // ---------------------------------------------------------------- rules

  listRules(companyId: string): Promise<BankRule[]> {
    return this.dbs.withTenant(companyId, (tx) => this.loadRules(tx, companyId));
  }

  createRule(companyId: string, input: BankRuleInput): Promise<BankRule> {
    return this.dbs.withTenant(companyId, async (tx) => {
      await this.validateRule(tx, companyId, input);
      const [row] = await tx
        .insert(bankRules)
        .values({ companyId, ...this.ruleValues(input) })
        .returning({ id: bankRules.id });
      return this.loadRule(tx, companyId, row.id);
    });
  }

  updateRule(companyId: string, id: string, input: BankRuleInput): Promise<BankRule> {
    return this.dbs.withTenant(companyId, async (tx) => {
      await this.loadRule(tx, companyId, id);
      await this.validateRule(tx, companyId, input);
      await tx
        .update(bankRules)
        .set({ ...this.ruleValues(input), updatedAt: new Date() })
        .where(and(eq(bankRules.companyId, companyId), eq(bankRules.id, id)));
      return this.loadRule(tx, companyId, id);
    });
  }

  deleteRule(companyId: string, id: string): Promise<void> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const r = await tx
        .delete(bankRules)
        .where(and(eq(bankRules.companyId, companyId), eq(bankRules.id, id)))
        .returning({ id: bankRules.id });
      if (!r.length) throw new NotFoundException('Дүрэм олдсонгүй');
    });
  }

  // ---------------------------------------------------------------- helpers: rules

  private ruleValues(i: BankRuleInput) {
    return {
      keyword: i.keyword.trim(),
      direction: i.direction,
      templateId: i.templateId,
      counterAccountId: i.counterAccountId,
      partnerId: i.partnerId,
      priority: i.priority,
      isActive: i.isActive,
    };
  }

  private async validateRule(tx: Tx, companyId: string, i: BankRuleInput): Promise<void> {
    if (i.templateId) {
      const [t] = await tx
        .select()
        .from(transactionTemplates)
        .where(and(eq(transactionTemplates.companyId, companyId), eq(transactionTemplates.id, i.templateId)));
      if (!t) throw new BadRequestException('Гүйлгээний загвар олдсонгүй');
      if (!t.isActive) throw new BadRequestException(`Загвар (${t.code}) идэвхгүй байна`);
      if ((i.direction === 'in' && t.direction !== 'receipt') || (i.direction === 'out' && t.direction !== 'payment')) {
        throw new BadRequestException(`Загвар (${t.code}) дүрмийн чиглэлтэй таарахгүй байна`);
      }
    }
    if (i.counterAccountId) await assertCounterAccount(tx, companyId, i.counterAccountId);
    if (i.partnerId) {
      const [p] = await tx
        .select({ id: partners.id })
        .from(partners)
        .where(and(eq(partners.companyId, companyId), eq(partners.id, i.partnerId)));
      if (!p) throw new BadRequestException('Харилцагч олдсонгүй');
    }
  }

  private async loadRules(tx: Tx, companyId: string): Promise<BankRule[]> {
    const rows = await tx
      .select()
      .from(bankRules)
      .where(eq(bankRules.companyId, companyId))
      .orderBy(asc(bankRules.priority), asc(bankRules.keyword), asc(bankRules.id));
    const accs = await this.accountMap(tx, companyId);
    const names = new Map(
      (
        await tx.select({ id: partners.id, name: partners.name }).from(partners).where(eq(partners.companyId, companyId))
      ).map((p) => [p.id, p.name]),
    );
    return rows.map((r) => ({
      id: r.id,
      keyword: r.keyword,
      direction: r.direction,
      templateId: r.templateId,
      counterAccount: r.counterAccountId ? (accs.get(r.counterAccountId) ?? null) : null,
      partner: r.partnerId ? { id: r.partnerId, name: names.get(r.partnerId) ?? '' } : null,
      priority: r.priority,
      isActive: r.isActive,
    }));
  }

  private async loadRule(tx: Tx, companyId: string, id: string): Promise<BankRule> {
    const r = (await this.loadRules(tx, companyId)).find((x) => x.id === id);
    if (!r) throw new NotFoundException('Дүрэм олдсонгүй');
    return r;
  }

  // ---------------------------------------------------------------- helpers: lines

  private async findAccount(tx: Tx, companyId: string, id: string) {
    const [a] = await tx
      .select()
      .from(cashBankAccounts)
      .where(and(eq(cashBankAccounts.companyId, companyId), eq(cashBankAccounts.id, id)));
    if (!a) throw new NotFoundException('Харилцах данс олдсонгүй');
    return a;
  }

  private async lock(tx: Tx, companyId: string, id: string): Promise<LineRow> {
    const [l] = await tx
      .select()
      .from(bankStatementLines)
      .where(and(eq(bankStatementLines.companyId, companyId), eq(bankStatementLines.id, id)))
      .for('update');
    if (!l) throw new NotFoundException('Хуулгын мөр олдсонгүй');
    return l;
  }

  private setStatus(tx: Tx, companyId: string, id: string, status: LineRow['status'], cashDocumentId: string | null) {
    return tx
      .update(bankStatementLines)
      .set({ status, cashDocumentId, updatedAt: new Date() })
      .where(and(eq(bankStatementLines.companyId, companyId), eq(bankStatementLines.id, id)));
  }

  private async loadOne(tx: Tx, companyId: string, id: string): Promise<BankStatementLine> {
    const [row] = await tx
      .select()
      .from(bankStatementLines)
      .where(and(eq(bankStatementLines.companyId, companyId), eq(bankStatementLines.id, id)));
    return (await this.toDtos(tx, companyId, [row]))[0];
  }

  private async toDtos(tx: Tx, companyId: string, rows: LineRow[]): Promise<BankStatementLine[]> {
    const docIds = rows.map((r) => r.cashDocumentId).filter((v): v is string => !!v);
    const docs = new Map<string, DocInfo>();
    if (docIds.length) {
      const ds = await tx
        .select({ id: cashDocuments.id, number: cashDocuments.number, status: cashDocuments.status })
        .from(cashDocuments)
        .where(and(eq(cashDocuments.companyId, companyId), inArray(cashDocuments.id, docIds)));
      for (const d of ds) docs.set(d.id, d);
    }
    const sugg = await this.suggest(
      tx,
      companyId,
      rows.filter((r) => r.status === 'new'),
    );
    return rows.map((r) => ({
      id: r.id,
      importId: r.importId,
      cashBankAccountId: r.cashBankAccountId,
      date: r.date,
      amount: new Decimal(r.amount).toFixed(2),
      description: r.description,
      reference: r.reference,
      counterpartyName: r.counterpartyName,
      counterpartyAccount: r.counterpartyAccount,
      status: r.status,
      cashDocument: r.cashDocumentId ? (docs.get(r.cashDocumentId) ?? null) : null,
      suggestion: r.status === 'new' ? (sugg.get(r.id) ?? null) : null,
    }));
  }

  private async accountMap(tx: Tx, companyId: string): Promise<Map<string, AccInfo>> {
    const rows = await tx
      .select({ id: accounts.id, code: accounts.code, name: accounts.name })
      .from(accounts)
      .where(eq(accounts.companyId, companyId));
    return new Map(rows.map((a) => [a.id, a]));
  }

  // ---------------------------------------------------------------- suggestions

  /** Мөрүүдийн санал. Харилцагч, дүрэм, дансыг нэг удаа ачаална; нээлттэй мөрийг нэг query-ээр. */
  private async suggest(tx: Tx, companyId: string, lines: LineRow[]): Promise<Map<string, BankStatementSuggestion>> {
    const out = new Map<string, BankStatementSuggestion>();
    if (!lines.length) return out;

    const partnerList: PartnerCandidate[] = await tx
      .select({
        id: partners.id,
        name: partners.name,
        registrationNumber: partners.registrationNumber,
        bankAccounts: partners.bankAccounts,
      })
      .from(partners)
      .where(and(eq(partners.companyId, companyId), eq(partners.isActive, true)));
    const partnerById = new Map(partnerList.map((p) => [p.id, p]));
    const ruleRows = await tx
      .select()
      .from(bankRules)
      .where(and(eq(bankRules.companyId, companyId), eq(bankRules.isActive, true)))
      .orderBy(asc(bankRules.priority), asc(bankRules.id));
    const rules: RuleCandidate[] = ruleRows;
    const accs = await this.accountMap(tx, companyId);
    const accByCode = new Map([...accs.values()].map((a) => [a.code, a]));
    const tplIds = ruleRows.map((r) => r.templateId).filter((v): v is string => !!v);
    const tpls = new Map<string, string>();
    if (tplIds.length) {
      const ts = await tx
        .select({ id: transactionTemplates.id, accountId: transactionTemplates.counterAccountId })
        .from(transactionTemplates)
        .where(and(eq(transactionTemplates.companyId, companyId), inArray(transactionTemplates.id, tplIds)));
      for (const t of ts) tpls.set(t.id, t.accountId);
    }

    const matches = new Map(lines.map((l) => [l.id, matchPartner(l, partnerList)]));
    const partnerIds = [...new Set([...matches.values()].flatMap((m) => (m ? [m.partner.id] : [])))];
    const itemsByPartner = new Map<string, Awaited<ReturnType<typeof queryItems>>>();
    if (partnerIds.length) {
      const items = await queryItems(tx, companyId, today(), [
        sql`partner_id in (${sql.join(
          partnerIds.map((p) => sql`${p}`),
          sql`, `,
        )})`,
        sql`remaining > 0`,
        sql`is_increase`,
      ]);
      for (const it of items) {
        const arr = itemsByPartner.get(it.partnerId) ?? [];
        arr.push(it);
        itemsByPartner.set(it.partnerId, arr);
      }
    }

    for (const l of lines) {
      const amount = new Decimal(l.amount);
      const inbound = amount.gt(0);
      const m = matches.get(l.id) ?? null;
      const rule = matchRule(l, rules);
      let partner: BankStatementSuggestion['partner'] = m
        ? { id: m.partner.id, name: m.partner.name, matchedBy: m.matchedBy }
        : null;
      const base: BankStatementSuggestion = {
        confidence: 'none',
        partner,
        templateId: null,
        counterAccount: null,
        openItem: null,
        ruleId: null,
        reason: 'Санал олдсонгүй',
      };

      const cands = m
        ? (itemsByPartner.get(m.partner.id) ?? []).filter((i) => i.side === (inbound ? 'receivable' : 'payable'))
        : [];
      if (m && cands.length) {
        const abs = amount.abs();
        const exact = cands.find((i) => new Decimal(i.remaining).eq(abs));
        const item = exact ?? cands[0];
        const acc = accs.get(item.accountId);
        if (acc) {
          const docNo = item.document?.number ?? item.entryNumber ?? '';
          out.set(l.id, {
            ...base,
            confidence: exact && m.confidence === 'high' ? 'high' : 'medium',
            counterAccount: acc,
            openItem: {
              lineId: item.lineId,
              entryNumber: item.entryNumber,
              documentNumber: item.document?.number ?? null,
              date: item.date,
              remaining: item.remaining,
            },
            reason: `${m.reason}; нээлттэй мөр ${docNo} (үлдэгдэл ${item.remaining})`,
          });
          continue;
        }
      }
      if (rule) {
        const accId = rule.counterAccountId ?? (rule.templateId ? tpls.get(rule.templateId) : undefined);
        if (!partner && rule.partnerId && partnerById.has(rule.partnerId)) {
          partner = { id: rule.partnerId, name: partnerById.get(rule.partnerId)!.name, matchedBy: 'name' };
        }
        out.set(l.id, {
          ...base,
          confidence: 'high',
          partner,
          templateId: rule.templateId,
          counterAccount: accId ? (accs.get(accId) ?? null) : null,
          ruleId: rule.id,
          reason: `Дүрэм: «${rule.keyword}»`,
        });
        continue;
      }
      if (m) {
        const def = accByCode.get(inbound ? '1201' : '3101') ?? null;
        out.set(l.id, {
          ...base,
          confidence: def ? 'medium' : 'none',
          counterAccount: def,
          reason: `${m.reason}; нээлттэй мөр олдсонгүй`,
        });
        continue;
      }
      out.set(l.id, base);
    }
    return out;
  }

  // ---------------------------------------------------------------- settlement

  private async settle(
    tx: Tx,
    companyId: string,
    userId: string,
    p: {
      settleLineId: string;
      partnerId: string;
      counterAccountId: string;
      entryId: string;
      receipt: boolean;
      abs: Decimal;
    },
  ): Promise<void> {
    const [item] = await queryItems(tx, companyId, today(), [sql`line_id = ${p.settleLineId}`]);
    if (!item) throw new BadRequestException('Тулгах нээлттэй мөр олдсонгүй');
    if (item.partnerId !== p.partnerId) throw new BadRequestException('Нээлттэй мөр өөр харилцагчийнх байна');
    if (item.accountId !== p.counterAccountId) {
      throw new BadRequestException('Нээлттэй мөрийн данс харьцсан дансаар таарахгүй байна');
    }
    // Мөнгөн баримтын харьцсан дансны мөр: орлого → Кт, зарлага → Дт; нээлттэй мөр эсрэг талынх байх ёстой
    const expected = p.receipt ? 'debit' : 'credit';
    if (item.direction !== expected) {
      throw new BadRequestException('Нээлттэй мөрийн чиглэл мөнгөн баримтын мөртэй тулгах боломжгүй байна');
    }
    const [counter] = await tx
      .select({ id: journalLines.id })
      .from(journalLines)
      .where(
        and(
          eq(journalLines.companyId, companyId),
          eq(journalLines.entryId, p.entryId),
          eq(journalLines.accountId, p.counterAccountId),
          eq(journalLines.partnerId, p.partnerId),
        ),
      );
    if (!counter) throw new BadRequestException('Мөнгөн баримтын харьцсан дансны мөр олдсонгүй');
    const amount = Decimal.min(new Decimal(item.remaining), p.abs);
    if (!amount.gt(0)) throw new BadRequestException('Нээлттэй мөрийн үлдэгдэл 0 байна');
    await this.settlements.create(tx, companyId, userId, {
      debitLineId: p.receipt ? item.lineId : counter.id,
      creditLineId: p.receipt ? counter.id : item.lineId,
      amount: amount.toFixed(2),
      kind: 'manual',
    });
  }
}
