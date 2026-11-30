import Decimal from 'decimal.js';
import type { PaymentCode, PosTaxType } from '@sanhuu/shared';
import type { PosReceiptGroup, PosReceiptPayload } from '../posapi/posapi.client';

/** Нэхэмжлэхийн НӨАТ-ын ангилал → PosAPI taxType (ТАМААГЛАЛ: албан ёсны баримтаар баталгаажуулна) */
export const TAX_TYPE_BY_TREATMENT: Record<string, PosTaxType> = {
  standard: 'VAT_ABLE',
  zero: 'VAT_ZERO',
  exempt: 'VAT_FREE',
  none: 'NOT_VAT',
};
/** Групп гаргах тогтвортой дараалал */
const TAX_TYPE_ORDER: PosTaxType[] = ['VAT_ABLE', 'VAT_ZERO', 'VAT_FREE', 'NOT_VAT'];

export interface ReceiptLineInput {
  description: string;
  quantity: string;
  vatTreatment: string;
  /** НӨАТ-тай нийт дүн */
  totalAmount: string;
  vatAmount: string;
}

export interface ReceiptBuildInput {
  merchantTin: string;
  districtCode: string;
  branchNo: string;
  posNo: string;
  classificationCode: string;
  measureUnit: string;
  lines: ReceiptLineInput[];
  type: 'B2C_RECEIPT' | 'B2B_RECEIPT';
  customerTin?: string | null;
  consumerNo?: string | null;
  paymentCode: PaymentCode;
  billIdSuffix: string;
}

const d2 = (v: Decimal.Value) => new Decimal(v).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);

/** B2B: НӨАТ төлөгч байгууллага + ТТД байвал. Бусад бүх тохиолдолд B2C. */
export function selectReceiptType(opts: {
  partnerType: 'organization' | 'individual';
  partnerIsVatPayer: boolean;
  tin: string | null;
}): 'B2C_RECEIPT' | 'B2B_RECEIPT' {
  return opts.tin && opts.partnerType === 'organization' && opts.partnerIsVatPayer ? 'B2B_RECEIPT' : 'B2C_RECEIPT';
}

/** 6 оронтой billIdSuffix (өдөр бүр POS дотор давтагдахгүй байх ёстой — санамсаргүй, хадгалагдаж retry-д дахин ашиглагдана) */
export function newBillIdSuffix(): string {
  return String(Math.floor(Math.random() * 1_000_000)).padStart(6, '0');
}

/**
 * Мөрүүдийг taxType-ээр бүлэглэж PosAPI payload үүсгэнэ. Дүнг Decimal-аар нэмнэ; нэгж үнэ = нийт дүн / тоо (НӨАТ-тай, 2 орон,
 * ROUND_HALF_UP) — мөрийн нийт дүн нэхэмжлэхийнхтэй яг тэнцүү хадгалагдана. Хотын татвар (totalCityTax) = 0.
 */
export function buildReceiptPayload(input: ReceiptBuildInput): PosReceiptPayload {
  const groups = new Map<PosTaxType, PosReceiptGroup>();
  for (const l of input.lines) {
    const taxType = TAX_TYPE_BY_TREATMENT[l.vatTreatment] ?? 'NOT_VAT';
    let g = groups.get(taxType);
    if (!g) {
      g = { totalAmount: '0.00', taxType, merchantTin: input.merchantTin, totalVAT: '0.00', totalCityTax: '0.00', items: [] };
      groups.set(taxType, g);
    }
    const qty = new Decimal(l.quantity);
    g.items.push({
      name: l.description,
      classificationCode: input.classificationCode,
      measureUnit: input.measureUnit,
      qty: qty.toString(),
      unitPrice: qty.isZero() ? '0.00' : d2(new Decimal(l.totalAmount).div(qty)),
      totalAmount: d2(l.totalAmount),
      totalVAT: d2(l.vatAmount),
      totalCityTax: '0.00',
    });
    g.totalAmount = d2(new Decimal(g.totalAmount).plus(l.totalAmount));
    g.totalVAT = d2(new Decimal(g.totalVAT).plus(l.vatAmount));
  }
  const receipts = TAX_TYPE_ORDER.filter((t) => groups.has(t)).map((t) => groups.get(t)!);
  const total = receipts.reduce((s, g) => s.plus(g.totalAmount), new Decimal(0));
  const vat = receipts.reduce((s, g) => s.plus(g.totalVAT), new Decimal(0));
  return {
    totalAmount: d2(total),
    totalVAT: d2(vat),
    totalCityTax: '0.00',
    districtCode: input.districtCode,
    merchantTin: input.merchantTin,
    branchNo: input.branchNo,
    posNo: input.posNo,
    ...(input.type === 'B2B_RECEIPT' && input.customerTin ? { customerTin: input.customerTin } : {}),
    ...(input.type === 'B2C_RECEIPT' && input.consumerNo ? { consumerNo: input.consumerNo } : {}),
    type: input.type,
    billIdSuffix: input.billIdSuffix,
    receipts,
    payments: [{ code: input.paymentCode, status: 'PAID', paidAmount: d2(total) }],
  };
}
