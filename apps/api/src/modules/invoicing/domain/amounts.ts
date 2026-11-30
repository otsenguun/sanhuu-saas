import type { InvoiceKind, VatTreatment } from '@sanhuu/shared';
import Decimal from 'decimal.js';

/**
 * Нэхэмжлэхийн дүнгийн цэвэр (pure) логик. JS number ашиглахгүй.
 * Дугуйлалт (баримтжуулсан дүрэм):
 *   мөрийн цэвэр дүн = round(тоо × нэгжийн үнэ, 2)          — ROUND_HALF_UP
 *   мөрийн НӨАТ      = round(цэвэр × хувь / 100, 2)          — ROUND_HALF_UP, мөр БҮРТ тусад нь
 *   мөрийн нийт      = цэвэр + НӨАТ;  толгойн дүн = мөрүүдийн нийлбэр (дахин дугуйлахгүй)
 * Нэгжийн үнэ НӨАТ-гүй. Хувь: standard → огноонд хүчинтэй VAT хувь, zero/exempt/none → 0.
 */

/** numeric(19,4) × numeric(19,2) үржвэр 20 оронтой default precision-оос давж болох тул өндөр нарийвчлалтай clone */
const D = Decimal.clone({ precision: 60, rounding: Decimal.ROUND_HALF_UP });

export const roundMoney = (v: Decimal.Value): Decimal => new D(v).toDecimalPlaces(2, D.ROUND_HALF_UP);

export interface LineCalcInput {
  quantity: string;
  unitPrice: string;
  vatTreatment: VatTreatment;
}

export interface LineAmounts {
  /** Хэрэглэсэн хувь "10.00" */
  vatRate: string;
  netAmount: string;
  vatAmount: string;
  totalAmount: string;
}

/** Мөрийн тооцоо. `standardRate` — standard мөрөнд хэрэглэх хувь (жишээ нь "10"). Цэвэр дүн 0 болбол алдаа. */
export function computeLine(input: LineCalcInput, standardRate: Decimal.Value | null): LineAmounts {
  const qty = new D(input.quantity);
  const price = new D(input.unitPrice);
  if (!qty.gt(0)) throw new Error('Тоо хэмжээ 0-ээс их байна');
  if (!price.gt(0)) throw new Error('Нэгжийн үнэ 0-ээс их байна');
  const net = roundMoney(qty.times(price));
  if (!net.gt(0)) throw new Error('Мөрийн дүн 0 болж байна (тоо × үнэ < 0.005)');
  let rate = new D(0);
  if (input.vatTreatment === 'standard') {
    if (standardRate === null) throw new Error('НӨАТ-ын хувь тодорхойгүй');
    rate = new D(standardRate);
  }
  const vat = roundMoney(net.times(rate).div(100));
  return {
    vatRate: rate.toFixed(2),
    netAmount: net.toFixed(2),
    vatAmount: vat.toFixed(2),
    totalAmount: net.plus(vat).toFixed(2),
  };
}

export interface InvoiceTotals {
  netAmount: string;
  vatAmount: string;
  totalAmount: string;
}

export function sumLines(lines: Pick<LineAmounts, 'netAmount' | 'vatAmount'>[]): InvoiceTotals {
  let net = new D(0);
  let vat = new D(0);
  for (const l of lines) {
    net = net.plus(l.netAmount);
    vat = vat.plus(l.vatAmount);
  }
  return { netAmount: net.toFixed(2), vatAmount: vat.toFixed(2), totalAmount: net.plus(vat).toFixed(2) };
}

/** Компани НӨАТ төлөгч биш бол зөвхөн 'none' */
export function allowedTreatments(companyIsVatPayer: boolean): VatTreatment[] {
  return companyIsVatPayer ? ['standard', 'zero', 'exempt', 'none'] : ['none'];
}

export interface PostingSourceLine {
  accountId: string;
  description: string;
  netAmount: string;
  vatAmount: string;
}

export interface PostingLine {
  accountId: string;
  debit: string;
  credit: string;
  description: string | null;
  partnerId: string | null;
}

/**
 * Борлуулалт: Дт авлага (харилцагч) нийт; Кт орлого мөр бүрийн цэвэр дүн; Кт НӨАТ-ын өглөг нийт НӨАТ (> 0 бол).
 * Худалдан авалт: Дт данс мөр бүрийн цэвэр дүн (НӨАТ хасагдахгүй бол цэвэр + НӨАТ); Дт НӨАТ-ын авлага
 * (хасагдах НӨАТ > 0 бол); Кт өглөг (харилцагч) нийт.
 */
export function buildPostingLines(input: {
  kind: InvoiceKind;
  partyAccountId: string;
  vatAccountId: string | null;
  partnerId: string;
  partyDescription: string;
  /** purchase: НӨАТ-ын авлагад бичих эсэх (компани НӨАТ төлөгч) */
  vatDeductible: boolean;
  lines: PostingSourceLine[];
}): PostingLine[] {
  const totals = sumLines(input.lines);
  const vat = new D(totals.vatAmount);
  const zero = '0.00';
  const out: PostingLine[] = [];
  if (input.kind === 'sales') {
    out.push({ accountId: input.partyAccountId, debit: totals.totalAmount, credit: zero, description: input.partyDescription, partnerId: input.partnerId });
    for (const l of input.lines) {
      out.push({ accountId: l.accountId, debit: zero, credit: new D(l.netAmount).toFixed(2), description: l.description, partnerId: null });
    }
    if (vat.gt(0)) {
      if (!input.vatAccountId) throw new Error('НӨАТ-ын данс тодорхойгүй');
      out.push({ accountId: input.vatAccountId, debit: zero, credit: vat.toFixed(2), description: 'НӨАТ', partnerId: null });
    }
    return out;
  }
  for (const l of input.lines) {
    const amount = input.vatDeductible ? new D(l.netAmount) : new D(l.netAmount).plus(l.vatAmount);
    out.push({ accountId: l.accountId, debit: amount.toFixed(2), credit: zero, description: l.description, partnerId: null });
  }
  if (input.vatDeductible && vat.gt(0)) {
    if (!input.vatAccountId) throw new Error('НӨАТ-ын данс тодорхойгүй');
    out.push({ accountId: input.vatAccountId, debit: vat.toFixed(2), credit: zero, description: 'НӨАТ', partnerId: null });
  }
  out.push({ accountId: input.partyAccountId, debit: zero, credit: totals.totalAmount, description: input.partyDescription, partnerId: input.partnerId });
  return out;
}
