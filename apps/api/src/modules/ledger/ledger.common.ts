import { BadRequestException } from '@nestjs/common';
import type { Account, CompanyRole, FiscalPeriod } from '@sanhuu/shared';
import { accounts, entrySource, fiscalPeriods } from '../../db/schema';
import { isValidIsoDate } from './domain/periods';

/** Ledger-д бичих (данс, журнал) эрхтэй хүмүүс. Унших — компанийн бүх гишүүн. */
export const LEDGER_WRITE_ROLES: CompanyRole[] = ['owner', 'chief_accountant', 'accountant'];
/** Тайлант үе хаах */
export const PERIOD_CLOSE_ROLES: CompanyRole[] = ['owner', 'chief_accountant'];
/** Хаасан үеийг дахин нээх */
export const PERIOD_REOPEN_ROLES: CompanyRole[] = ['owner'];

/** Бичилт, сторно, гүйлгээ балансад тооцогдох төлөвүүд (ноорог ороцохгүй) */
export const BOOKED_STATUSES = ['posted', 'reversed'] as const;

/** Журналын бичилтийн эх үүсвэр: manual (журнал) | treasury (мөнгөн баримт, шилжүүлэг) | opening (эхний үлдэгдэл) */
export type EntrySource = (typeof entrySource.enumValues)[number];

/**
 * Эхний үлдэгдлийн бичилт (source='opening') нь огнооныхоо ӨМНӨХ өдрийн эцсийн үлдэгдлийг илэрхийлнэ:
 * `from` огнооноос эхлэх тайлангийн эхний үлдэгдэлд огноо < from бичилтүүд + from-нд огноолсон opening бичилт орно.
 */
export const OPENING_SOURCE = 'opening' as const satisfies EntrySource;

export type AccountRow = typeof accounts.$inferSelect;
export type PeriodRow = typeof fiscalPeriods.$inferSelect;

export const toAccountDto = (r: AccountRow): Account => ({
  id: r.id,
  code: r.code,
  name: r.name,
  type: r.type,
  normalBalance: r.normalBalance,
  parentId: r.parentId,
  isGroup: r.isGroup,
  isActive: r.isActive,
  partnerLedger: r.partnerLedger,
  currency: (r.currency as Account['currency']) ?? null,
});

export const toPeriodDto = (r: PeriodRow): FiscalPeriod => ({
  id: r.id,
  year: r.year,
  month: r.month,
  startDate: r.startDate,
  endDate: r.endDate,
  status: r.status,
});

/** "YYYY-MM-DD" бодит огноо эсэхийг шалгана (жишээ нь 2026-02-30 → 400) */
export function assertDate(value: string, label = 'Огноо'): void {
  if (!isValidIsoDate(value)) throw new BadRequestException(`${label} буруу байна: ${value}`);
}

export function assertDateRange(from: string, to: string): void {
  assertDate(from, 'Эхлэх огноо');
  assertDate(to, 'Дуусах огноо');
  if (from > to) throw new BadRequestException('Эхлэх огноо дуусах огнооноос хойш байж болохгүй');
}

/** PostgreSQL алдааны код (drizzle алдааг cause-д ороосон байж болно) */
export function pgErrorCode(err: unknown): string | undefined {
  let e: unknown = err;
  for (let i = 0; i < 3 && e && typeof e === 'object'; i++) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code)) return code;
    e = (e as { cause?: unknown }).cause;
  }
  return undefined;
}

export const PG_UNIQUE_VIOLATION = '23505';
