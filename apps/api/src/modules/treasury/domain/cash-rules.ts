import type { CashDocType } from '@sanhuu/shared';
import Decimal from 'decimal.js';

export interface PostingLine {
  accountId: string;
  debit: string;
  credit: string;
  partnerId: string | null;
  /** Iteration 11: валютын дансны мөр */
  currency?: string | null;
  amountCurrency?: string | null;
}

/** Валютын баримтын төгрөгийн дүн: валютын дүн × ханш, 2 орон (half-up) */
export function mntFromCurrency(amountCurrency: Decimal.Value, rate: Decimal.Value): string {
  return new Decimal(amountCurrency).times(rate).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}

/**
 * Мөнгөн баримтын журналын мөрүүд (posting rule):
 *   receipt: Дт касс/харилцах, Кт харьцсан данс
 *   payment: Дт харьцсан данс, Кт касс/харилцах
 * Харилцагчийг харьцсан дансны мөрөнд бичнэ.
 */
export function buildDocumentLines(input: {
  type: CashDocType;
  cashAccountId: string;
  counterAccountId: string;
  amount: Decimal.Value;
  partnerId?: string | null;
  /** Iteration 11: валютын касс/харилцах — кассын мөрөнд; харьцсан данс ижил валюттай бол түүнд ч бас */
  currency?: string | null;
  amountCurrency?: Decimal.Value | null;
  counterCurrency?: string | null;
}): PostingLine[] {
  const amount = new Decimal(input.amount);
  if (!amount.gt(0)) throw new Error('Amount must be positive');
  const value = amount.toFixed(2);
  const cur =
    input.currency && input.amountCurrency != null
      ? { currency: input.currency, amountCurrency: new Decimal(input.amountCurrency).toFixed(2) }
      : {};
  const cash = { accountId: input.cashAccountId, partnerId: null, ...cur };
  const counter = {
    accountId: input.counterAccountId,
    partnerId: input.partnerId ?? null,
    ...(input.counterCurrency && input.counterCurrency === input.currency ? cur : {}),
  };
  return input.type === 'receipt'
    ? [
        { ...cash, debit: value, credit: '0.00' },
        { ...counter, debit: '0.00', credit: value },
      ]
    : [
        { ...counter, debit: value, credit: '0.00' },
        { ...cash, debit: '0.00', credit: value },
      ];
}

/** Дотоод шилжүүлэг: Дт хүлээн авах данс, Кт илгээх данс */
export function buildTransferLines(input: { fromAccountId: string; toAccountId: string; amount: Decimal.Value }): PostingLine[] {
  const value = new Decimal(input.amount).toFixed(2);
  return [
    { accountId: input.toAccountId, debit: value, credit: '0.00', partnerId: null },
    { accountId: input.fromAccountId, debit: '0.00', credit: value, partnerId: null },
  ];
}

/**
 * Тухайн огноонд кассаас гаргаж болох хамгийн их дүн. Гарсан мөнгө тухайн өдөр болон түүнээс хойших өдөр бүрийн
 * эцсийн үлдэгдлийг бууруулна, тиймээс боломжит дүн = min(тухайн өдрийн эцсийн үлдэгдэл, хойших өдрүүдийн эцсийн үлдэгдэл).
 * @param balanceAtDate тухайн өдрийн эцсийн үлдэгдэл (тухайн өдрийн гүйлгээг оруулаад)
 * @param laterDailyNets хойших өдрүүдийн цэвэр хөдөлгөөн (Дт − Кт), огноогоор эрэмбэлсэн
 */
export function availableCash(balanceAtDate: Decimal.Value, laterDailyNets: Decimal.Value[]): Decimal {
  let running = new Decimal(balanceAtDate);
  let min = running;
  for (const net of laterDailyNets) {
    running = running.plus(net);
    if (running.lt(min)) min = running;
  }
  return min;
}
