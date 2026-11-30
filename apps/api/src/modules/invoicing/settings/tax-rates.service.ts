import { BadRequestException, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import type { TaxRate } from '@sanhuu/shared';
import { asc, eq } from 'drizzle-orm';
import { DbService, type Tx } from '../../../db/db.service';
import { taxRates } from '../../../db/schema';
import { pickRate } from '../domain/rules';
import seed from '../seed/tax-rates.json';

export const VAT_CODE = 'VAT';

/**
 * Глобал, хүчин төгөлдөр болох огноотой татварын хувь (PLAN §2.3 #6 — кодонд бичихгүй).
 * Апп эхлэхэд seed-ийн байхгүй мөрийг нэмнэ (ON CONFLICT DO NOTHING); хүснэгт байхгүй (migration хийгдээгүй) бол
 * анхааруулаад үргэлжилнэ.
 */
@Injectable()
export class TaxRatesService implements OnModuleInit {
  private readonly logger = new Logger(TaxRatesService.name);

  constructor(private readonly dbs: DbService) {}

  async onModuleInit(): Promise<void> {
    try {
      await this.dbs.db
        .insert(taxRates)
        .values(seed.rates.map((r) => ({ code: r.code, rate: r.rate, effectiveFrom: r.effectiveFrom, note: r.note })))
        .onConflictDoNothing({ target: [taxRates.code, taxRates.effectiveFrom] });
    } catch (err) {
      this.logger.warn(`Tax rate seed skipped: ${(err as Error).message}`);
    }
  }

  async list(code?: string): Promise<TaxRate[]> {
    const rows = await this.dbs.db
      .select()
      .from(taxRates)
      .where(code ? eq(taxRates.code, code) : undefined)
      .orderBy(asc(taxRates.code), asc(taxRates.effectiveFrom));
    return rows.map((r) => ({ id: r.id, code: r.code, rate: trimRate(r.rate), effectiveFrom: r.effectiveFrom, note: r.note }));
  }

  /** Огноонд хүчинтэй НӨАТ-ын хувь ("10.0000"); бүртгэгдээгүй бол 400 */
  async vatRateOn(tx: Tx, date: string): Promise<string> {
    const rows = await tx.select({ rate: taxRates.rate, effectiveFrom: taxRates.effectiveFrom }).from(taxRates).where(eq(taxRates.code, VAT_CODE));
    const r = pickRate(rows, date);
    if (!r) throw new BadRequestException(`${date} огноонд хүчинтэй НӨАТ-ын хувь бүртгэгдээгүй байна`);
    return r.rate;
  }
}

/** "10.0000" → "10.00" (string дээр, float ашиглахгүй) */
function trimRate(rate: string): string {
  const [i, f = ''] = rate.split('.');
  return `${i}.${(f + '00').slice(0, 2)}${f.slice(2).replace(/0+$/, '')}`;
}
