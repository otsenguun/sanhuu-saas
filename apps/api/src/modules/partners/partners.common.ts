import type { CompanyRole, Partner } from '@sanhuu/shared';
import { partners } from '../../db/schema';

/** Харилцагч бүртгэх/засах эрхтэй хүмүүс. Унших — компанийн бүх гишүүн. */
export const PARTNER_WRITE_ROLES: CompanyRole[] = ['owner', 'chief_accountant', 'accountant', 'cashier'];

export type PartnerRow = typeof partners.$inferSelect;

export const toPartnerDto = (r: PartnerRow): Partner => ({
  id: r.id,
  code: r.code,
  type: r.type,
  name: r.name,
  registrationNumber: r.registrationNumber,
  isVatPayer: r.isVatPayer,
  isCustomer: r.isCustomer,
  isSupplier: r.isSupplier,
  bankAccounts: r.bankAccounts,
  phone: r.phone,
  email: r.email,
  address: r.address,
  note: r.note,
  isActive: r.isActive,
  createdAt: r.createdAt.toISOString(),
});

/** Сонголттой текст талбар: trim, хоосон бол null; undefined хэвээр (илгээгээгүй) */
export function optionalText(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const v = value.trim();
  return v === '' ? null : v;
}

/** PostgreSQL алдааны код + constraint нэр (drizzle алдааг cause-д ороосон байж болно) */
export function pgError(err: unknown): { code?: string; constraint?: string } {
  let e: unknown = err;
  for (let i = 0; i < 3 && e && typeof e === 'object'; i++) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code)) {
      const constraint = (e as { constraint?: unknown }).constraint;
      return { code, constraint: typeof constraint === 'string' ? constraint : undefined };
    }
    e = (e as { cause?: unknown }).cause;
  }
  return {};
}

export const PG_UNIQUE_VIOLATION = '23505';
export const REGNO_UNIQUE_CONSTRAINT = 'partners_company_regno_uq';

/** LIKE pattern-ийн тусгай тэмдэгтүүдийг (\ % _) escape хийнэ */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/** Банкны дансны жагсаалт: trim, хоосон хасах, давхардал хасах (дарааллыг хадгална) */
export function normalizeBankAccounts(list: string[]): string[] {
  return [...new Set(list.map((v) => v.trim()).filter((v) => v !== ''))];
}
