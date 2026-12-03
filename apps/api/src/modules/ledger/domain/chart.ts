import { z } from 'zod';
import { AccountType, NormalBalance, PartnerLedger } from '@sanhuu/shared';

export function defaultNormalBalance(type: AccountType): NormalBalance {
  return type === 'asset' || type === 'expense' ? 'debit' : 'credit';
}

export const SeedAccount = z.object({
  code: z.string().regex(/^\d{3,10}$/),
  name: z.string().min(2).max(200),
  parent: z.string().optional(),
  type: AccountType.optional(),
  normalBalance: NormalBalance.optional(),
  isGroup: z.boolean().optional(),
  /** Санхүүгийн тайлангийн мөрийн код (statements модулийн тодорхойлолт); хүүхэд данс тодорхойлоогүй бол эцгээсээ өвлөнө */
  statementLine: z
    .string()
    .regex(/^[A-Z][A-Z0-9_]*$/)
    .optional(),
  /** Харилцагчаар нээлттэй тооцоо хөтлөх данс (авлага/өглөг) — arap */
  partnerLedger: PartnerLedger.optional(),
});
export type SeedAccount = z.infer<typeof SeedAccount>;

export const ChartSeed = z.object({
  _note: z.string(),
  version: z.number().int(),
  accounts: z.array(SeedAccount).min(1),
});
export type ChartSeed = z.infer<typeof ChartSeed>;

export interface ResolvedSeedAccount {
  code: string;
  name: string;
  parentCode: string | null;
  type: AccountType;
  normalBalance: NormalBalance;
  isGroup: boolean;
  /** Seed-д шууд заасан тайлангийн мөрийн код (өвлөсөн бол null) */
  statementLine: string | null;
  partnerLedger: PartnerLedger | null;
}

/**
 * Seed-ийг шалгаж, төрөл (эцгээс өвлөнө) болон хэвийн үлдэгдлийг (төрлөөс) тодорхойлно.
 * Дүрэм: код давтагдахгүй; эцэг нь өмнө нь жагсаагдсан бүлэг данс; хүүхэд эцэгтэйгээ ижил төрөлтэй.
 * Буцаах дараалал = оролтын дараалал (эцэг үргэлж хүүхдээсээ өмнө).
 */
export function resolveChart(input: unknown): ResolvedSeedAccount[] {
  const seed = ChartSeed.parse(input);
  const byCode = new Map<string, ResolvedSeedAccount>();
  const out: ResolvedSeedAccount[] = [];

  for (const a of seed.accounts) {
    if (byCode.has(a.code)) throw new Error(`Duplicate account code in seed: ${a.code}`);
    let type: AccountType;
    if (a.parent) {
      const parent = byCode.get(a.parent);
      if (!parent) throw new Error(`Seed account ${a.code}: parent ${a.parent} must be listed before it`);
      if (!parent.isGroup) throw new Error(`Seed account ${a.code}: parent ${a.parent} is not a group`);
      if (a.type && a.type !== parent.type) {
        throw new Error(`Seed account ${a.code}: type ${a.type} differs from parent type ${parent.type}`);
      }
      type = parent.type;
    } else {
      if (!a.type) throw new Error(`Seed root account ${a.code} must declare a type`);
      type = a.type;
    }
    const resolved: ResolvedSeedAccount = {
      code: a.code,
      name: a.name,
      parentCode: a.parent ?? null,
      type,
      normalBalance: a.normalBalance ?? defaultNormalBalance(type),
      isGroup: a.isGroup ?? false,
      statementLine: a.statementLine ?? null,
      partnerLedger: a.partnerLedger ?? null,
    };
    byCode.set(a.code, resolved);
    out.push(resolved);
  }
  return out;
}
