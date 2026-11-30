import Decimal from 'decimal.js';
import { openingBalanceTotals, type Account, type OpeningBalances, type OpeningBalancesInput } from '@sanhuu/shared';
import { isPostableAccount } from './account-tree';
import { newLineKey } from './journal-lines';
import { parseMoneyInput } from './money-input';

/** Эхний үлдэгдлийн формын мөр (дүн нь хэрэглэгчийн оруулсан string) */
export type OpeningDraftLine = {
  key: string;
  accountId: string;
  partnerId: string;
  partnerName: string;
  debit: string;
  credit: string;
};

export const emptyOpeningLine = (patch: Partial<OpeningDraftLine> = {}): OpeningDraftLine => ({
  key: newLineKey(),
  accountId: '',
  partnerId: '',
  partnerName: '',
  debit: '',
  credit: '',
  ...patch,
});

export function draftFromOpening(data: OpeningBalances | undefined): OpeningDraftLine[] {
  const lines = (data?.lines ?? []).map((l) =>
    emptyOpeningLine({
      accountId: l.accountId,
      partnerId: l.partnerId ?? '',
      partnerName: l.partnerName ?? '',
      debit: new Decimal(l.debit).isZero() ? '' : l.debit,
      credit: new Decimal(l.credit).isZero() ? '' : l.credit,
    }),
  );
  return lines.length ? lines : [emptyOpeningLine(), emptyOpeningLine()];
}

/** Данс, дүн, харилцагч бүгд хоосон — хадгалахад тооцохгүй */
export const isBlankOpeningLine = (l: OpeningDraftLine): boolean =>
  !l.accountId && !l.partnerId && parseMoneyInput(l.debit).isZero() && parseMoneyInput(l.credit).isZero();

export type OpeningValidation = {
  lineErrors: Record<string, string>;
  totalDebit: string;
  totalCredit: string;
  /** Дт − Кт */
  difference: string;
  balanced: boolean;
  /** Хадгалахад бэлэн: мөрийн алдаагүй, Дт = Кт > 0 */
  canSave: boolean;
  /** Хадгалах боломжгүй шалтгаан (товч дээр) */
  reason: string | null;
};

export function validateOpeningDraft(lines: OpeningDraftLine[], accounts: Account[]): OpeningValidation {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const lineErrors: Record<string, string> = {};
  const filled = lines.filter((l) => !isBlankOpeningLine(l));
  for (const l of filled) {
    const d = parseMoneyInput(l.debit);
    const c = parseMoneyInput(l.credit);
    if (!l.accountId) lineErrors[l.key] = 'Данс сонгоно уу';
    else if (!isPostableAccount(byId.get(l.accountId))) lineErrors[l.key] = 'Бүлэг эсвэл идэвхгүй дансанд үлдэгдэл оруулах боломжгүй';
    else if (d.gt(0) && c.gt(0)) lineErrors[l.key] = 'Мөр бүр зөвхөн дебит эсвэл кредит дүнтэй байна';
    else if (d.isNeg() || c.isNeg()) lineErrors[l.key] = 'Сөрөг дүн оруулах боломжгүй';
  }
  const totals = openingBalanceTotals(filled.map((l) => ({ debit: parseMoneyInput(l.debit).toFixed(2), credit: parseMoneyInput(l.credit).toFixed(2) })));
  const diff = new Decimal(totals.difference);
  const balanced = diff.isZero();
  const hasAmount = new Decimal(totals.totalDebit).gt(0);
  const hasErrors = Object.keys(lineErrors).length > 0;
  const reason = hasErrors
    ? 'Мөрийн алдааг засна уу'
    : !hasAmount
      ? 'Үлдэгдэл оруулна уу'
      : !balanced
        ? 'Дебит, кредитийн нийлбэр тэнцэхгүй байна'
        : null;
  return { lineErrors, ...totals, balanced, canSave: reason === null, reason };
}

/** Тэг мөрийг хаяж API-ийн оролт болгоно */
export function toOpeningBalancesInput(date: string, lines: OpeningDraftLine[]): OpeningBalancesInput {
  return {
    date: date || undefined,
    lines: lines
      .filter((l) => l.accountId && (!parseMoneyInput(l.debit).isZero() || !parseMoneyInput(l.credit).isZero()))
      .map((l) => ({
        accountId: l.accountId,
        partnerId: l.partnerId || null,
        debit: parseMoneyInput(l.debit).toFixed(2),
        credit: parseMoneyInput(l.credit).toFixed(2),
      })),
  };
}
