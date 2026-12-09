import Decimal from 'decimal.js';
import type { z } from 'zod';
import {
  CreatePartnerInput,
  EmployeeImportRow,
  FixedAssetImportRow,
  ItemImportRow,
  OpeningBalanceImportRow,
  PartnerImportRow,
  type DataImportError,
  type DataImportKind,
} from '@sanhuu/shared';

/** Mock: Excel импортын мөрийн шалгалт (цэвэр функц; backend-ийн дүрмийг дуурайна) */
export interface ImportCtx {
  /** Одоо байгаа харилцагчийн регистр (том үсгээр) */
  partnerRegnos: Set<string>;
  /** Одоо байгаа барааны код (жижиг үсгээр) */
  itemCodes: Set<string>;
  employeeCodes: Set<string>;
  assetCodes: Set<string>;
  /** Дансны код → данс */
  accounts: Map<string, { id: string; isGroup: boolean; isActive: boolean }>;
  /** Харилцагчийн регистр (том үсгээр) эсвэл код → харилцагч */
  partners: Map<string, { id: string; isActive: boolean }>;
}

export interface ImportValidation {
  errors: DataImportError[];
  /** Schema-аар цэвэрлэсэн мөрүүд (алдаатай мөр хоосон объект) */
  parsed: Record<string, unknown>[];
  totals: { debit: string; credit: string } | null;
}

const SCHEMAS = {
  partners: PartnerImportRow,
  items: ItemImportRow,
  employees: EmployeeImportRow,
  fixed_assets: FixedAssetImportRow,
  opening_balances: OpeningBalanceImportRow,
} as const satisfies Record<DataImportKind, z.ZodObject>;

export function validateImportRows(kind: DataImportKind, rows: unknown[], ctx: ImportCtx): ImportValidation {
  const errors: DataImportError[] = [];
  const parsed: Record<string, unknown>[] = [];
  const err = (row: number, field: string | null, message: string) => errors.push({ row, field, message });
  const seen = new Set<string>();
  const dup = (row: number, field: string, key: string, existing: Set<string>, label: string) => {
    if (existing.has(key)) err(row, field, `${label} бүртгэлтэй байна`);
    else if (seen.has(`${field}:${key}`)) err(row, field, `${label} файлд давхардсан байна`);
    seen.add(`${field}:${key}`);
  };
  let debit = new Decimal(0);
  let credit = new Decimal(0);

  rows.forEach((raw, i) => {
    const row = i + 1;
    const r = SCHEMAS[kind].safeParse(raw);
    if (!r.success) {
      for (const issue of r.error.issues) err(row, typeof issue.path[0] === 'string' ? issue.path[0] : null, issue.message);
      parsed.push({});
      return;
    }
    const d = r.data as Record<string, any>;
    parsed.push(d);
    const before = errors.length;
    switch (kind) {
      case 'partners': {
        const p = CreatePartnerInput.safeParse({ ...d, bankAccounts: d.bankAccount ? [d.bankAccount] : [] });
        if (!p.success) for (const issue of p.error.issues) err(row, typeof issue.path[0] === 'string' ? issue.path[0] : 'registrationNumber', issue.message);
        else if (d.registrationNumber) dup(row, 'registrationNumber', String(d.registrationNumber).toUpperCase(), ctx.partnerRegnos, 'Регистр');
        break;
      }
      case 'items':
        dup(row, 'code', String(d.code).toLowerCase(), ctx.itemCodes, 'Код');
        if (d.inventoryAccountCode) {
          const a = ctx.accounts.get(d.inventoryAccountCode);
          if (!a) err(row, 'inventoryAccountCode', 'Данс олдсонгүй');
          else if (a.isGroup || !a.isActive) err(row, 'inventoryAccountCode', 'Бүлэг эсвэл идэвхгүй данс байна');
        }
        break;
      case 'employees':
        dup(row, 'code', String(d.code).toLowerCase(), ctx.employeeCodes, 'Код');
        break;
      case 'fixed_assets':
        dup(row, 'code', String(d.code).toLowerCase(), ctx.assetCodes, 'Код');
        break;
      case 'opening_balances': {
        const a = ctx.accounts.get(d.accountCode);
        if (!a) err(row, 'accountCode', 'Данс олдсонгүй');
        else if (a.isGroup) err(row, 'accountCode', 'Бүлэг дансанд үлдэгдэл оруулах боломжгүй');
        else if (!a.isActive) err(row, 'accountCode', 'Идэвхгүй данс байна');
        if (d.partner) {
          const p = ctx.partners.get(String(d.partner).toUpperCase());
          if (!p) err(row, 'partner', 'Харилцагч олдсонгүй');
          else if (!p.isActive) err(row, 'partner', 'Харилцагч идэвхгүй байна');
        }
        const dd = new Decimal(d.debit);
        const cc = new Decimal(d.credit);
        if (dd.isNegative() || cc.isNegative() || (!dd.isZero() && !cc.isZero())) {
          err(row, null, 'Мөр бүр зөвхөн дебит эсвэл кредит дүнтэй байна (сөрөг дүнгүй)');
        }
        debit = debit.plus(dd);
        credit = credit.plus(cc);
        break;
      }
    }
    if (errors.length > before) parsed[parsed.length - 1] = {};
  });

  let totals: ImportValidation['totals'] = null;
  if (kind === 'opening_balances') {
    totals = { debit: debit.toFixed(2), credit: credit.toFixed(2) };
    if (rows.length > 0 && !debit.eq(credit)) err(0, null, `Дебит (${totals.debit}) ба кредитийн (${totals.credit}) нийлбэр тэнцэхгүй байна`);
  }
  return { errors, parsed, totals };
}
