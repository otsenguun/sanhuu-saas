import { z } from 'zod';
import { moneyString, uuid } from './common';

/**
 * e-barimt (ТЕГ PosAPI 3.0) — эзэмшигч: ebarimt агент. Бүх endpoint: Bearer + X-Company-Id.
 * Бичих эрх: owner, chief_accountant, accountant (тохиргоо: owner, chief_accountant). Унших: бүх гишүүн.
 *
 * Тохиргоо
 *   GET  /api/ebarimt/settings                 -> EbarimtSettings (байхгүй бол идэвхгүй анхдагч утга)
 *   PUT  /api/ebarimt/settings  EbarimtSettingsInput -> EbarimtSettings   (owner, chief_accountant)
 *
 * Баримт
 *   GET  /api/ebarimt/receipts?status&type&sourceId&from&to&search&page&pageSize -> Paginated<Receipt>
 *   GET  /api/ebarimt/receipts/:id             -> Receipt
 *   POST /api/ebarimt/receipts  IssueReceiptInput -> Receipt (201)
 *        Батлагдсан борлуулалтын нэхэмжлэхэд баримт хэвлэнэ. Нэхэмжлэхэд идэвхтэй (буцаагдаагүй) баримт байвал 409.
 *        PosAPI алдаа өгвөл ч 201 + status='failed' + error (дараа нь retry хийнэ).
 *        B2B: худалдан авагч НӨАТ төлөгч байгууллага + ТТД (оролтоор эсвэл регистрээр олдсон) байвал; үгүй бол B2C.
 *   POST /api/ebarimt/receipts/:id/return      -> Receipt   (зөвхөн issued; PosAPI алдаа → 502)
 *        Нэхэмжлэх цуцлагдахад автоматаар буцаана.
 *   POST /api/ebarimt/receipts/:id/retry       -> Receipt   (зөвхөн failed)
 *   GET  /api/ebarimt/status                   -> EbarimtStatus  (PosAPI /rest/info; хүрэхгүй бол 502)
 *   POST /api/ebarimt/send-data                -> EbarimtSendDataResult (PosAPI /rest/sendData)
 *
 * АНХААР: PosAPI-ийн талбарын нэр, код, хостинг/оператор загварыг production-оос өмнө албан ёсны PosAPI 3.0
 * баримт бичиг болон ТЕГ-тай тулгана.
 */

export const ReceiptStatus = z.enum(['pending', 'issued', 'failed', 'returned']);
export type ReceiptStatus = z.infer<typeof ReceiptStatus>;
export const ReceiptStatusLabel: Record<ReceiptStatus, string> = {
  pending: 'Илгээж байна',
  issued: 'Хэвлэсэн',
  failed: 'Амжилтгүй',
  returned: 'Буцаасан',
};

export const ReceiptType = z.enum(['B2C_RECEIPT', 'B2B_RECEIPT']);
export type ReceiptType = z.infer<typeof ReceiptType>;
export const ReceiptTypeLabel: Record<ReceiptType, string> = {
  B2C_RECEIPT: 'Иргэнд (B2C)',
  B2B_RECEIPT: 'Байгууллагад (B2B)',
};

export const ReceiptSourceType = z.enum(['sales_invoice']);
export type ReceiptSourceType = z.infer<typeof ReceiptSourceType>;

export const PosTaxType = z.enum(['VAT_ABLE', 'VAT_FREE', 'VAT_ZERO', 'NOT_VAT']);
export type PosTaxType = z.infer<typeof PosTaxType>;
export const PosTaxTypeLabel: Record<PosTaxType, string> = {
  VAT_ABLE: 'НӨАТ-тай',
  VAT_FREE: 'НӨАТ-аас чөлөөлөгдсөн',
  VAT_ZERO: 'НӨАТ 0%',
  NOT_VAT: 'НӨАТ-гүй',
};

export const PaymentCode = z.enum(['CASH', 'PAYMENT_CARD']);
export type PaymentCode = z.infer<typeof PaymentCode>;
export const PaymentCodeLabel: Record<PaymentCode, string> = { CASH: 'Бэлэн', PAYMENT_CARD: 'Картаар' };

// ───────────── Тохиргоо ─────────────

const optionalPattern = (re: RegExp, msg: string) => z.string().trim().refine((v) => v === '' || re.test(v), msg);

export const EbarimtSettingsInput = z
  .object({
    enabled: z.boolean(),
    /** ТТД (татвар төлөгчийн дугаар) */
    merchantTin: optionalPattern(/^\d{7,14}$/, 'ТТД зөвхөн тооноос тогтоно (7-14 орон)').default(''),
    /** Аймаг/дүүргийн код (4 орон) */
    districtCode: optionalPattern(/^\d{4}$/, 'Дүүргийн код 4 оронтой тоо байна').default(''),
    branchNo: optionalPattern(/^\d{1,6}$/, 'Салбарын дугаар тоо байна').default('001'),
    posNo: z.string().trim().max(20).default('001'),
    posApiBaseUrl: z
      .string()
      .trim()
      .url('PosAPI хаяг буруу байна')
      .refine((v) => /^https?:\/\//i.test(v), 'PosAPI хаяг http/https байна')
      .transform((v) => v.replace(/\/+$/, ''))
      .default('http://localhost:7080'),
    autoIssue: z.boolean().default(false),
    /** Нэхэмжлэхийн мөрөнд ангиллын код байхгүй тул анхдагч утга */
    defaultClassificationCode: z.string().trim().regex(/^\d{3,10}$/, 'Ангиллын код тоо байна').default('0000000'),
    defaultMeasureUnit: z.string().trim().min(1).max(20).default('ш'),
  })
  .refine((v) => !v.enabled || (v.merchantTin !== '' && v.districtCode !== ''), {
    message: 'e-barimt идэвхжүүлэхэд ТТД болон дүүргийн код заавал шаардлагатай',
  });
export type EbarimtSettingsInput = z.infer<typeof EbarimtSettingsInput>;

export const EbarimtSettings = z.object({
  enabled: z.boolean(),
  merchantTin: z.string(),
  districtCode: z.string(),
  branchNo: z.string(),
  posNo: z.string(),
  posApiBaseUrl: z.string(),
  autoIssue: z.boolean(),
  defaultClassificationCode: z.string(),
  defaultMeasureUnit: z.string(),
  updatedAt: z.string().nullable(),
});
export type EbarimtSettings = z.infer<typeof EbarimtSettings>;

// ───────────── Баримт ─────────────

export const IssueReceiptInput = z.object({
  invoiceId: uuid,
  /** Худалдан авагчийн ТТД (B2B). Өгөөгүй бол харилцагчийн регистрээр олохыг оролдоно */
  customerTin: z.string().trim().regex(/^\d{7,14}$/, 'ТТД зөвхөн тоо байна').optional(),
  /** Иргэний е-баримтын дугаар (B2C, сугалаа/хөнгөлөлт) */
  consumerNo: z.string().trim().max(20).optional(),
  paymentCode: PaymentCode.default('CASH'),
});
export type IssueReceiptInput = z.infer<typeof IssueReceiptInput>;

export const ReceiptQuery = z.object({
  status: ReceiptStatus.optional(),
  type: ReceiptType.optional(),
  sourceId: uuid.optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  /** ДДТД, нэхэмжлэхийн дугаар, ТТД дээр ILIKE */
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
export type ReceiptQuery = z.infer<typeof ReceiptQuery>;

export const Receipt = z.object({
  id: uuid,
  sourceType: ReceiptSourceType,
  sourceId: uuid,
  sourceNumber: z.string().nullable(),
  type: ReceiptType,
  customerTin: z.string().nullable(),
  consumerNo: z.string().nullable(),
  totalAmount: moneyString,
  vatAmount: moneyString,
  cityTaxAmount: moneyString,
  status: ReceiptStatus,
  /** ДДТД — баримтын дахин давтагдашгүй дугаар */
  ddtd: z.string().nullable(),
  lottery: z.string().nullable(),
  qrData: z.string().nullable(),
  error: z.string().nullable(),
  attempts: z.number().int(),
  issuedAt: z.string().nullable(),
  returnedAt: z.string().nullable(),
  createdAt: z.string(),
  /** PosAPI-д илгээсэн payload (дэлгэрэнгүй харахад) */
  payload: z.unknown().optional(),
});
export type Receipt = z.infer<typeof Receipt>;

export const EbarimtStatus = z.object({
  operatorName: z.string().nullable(),
  operatorTin: z.string().nullable(),
  lastSentDate: z.string().nullable(),
  leftLotteries: z.number().nullable(),
  /** PosAPI-аас ирсэн бусад мэдээлэл */
  raw: z.unknown().optional(),
});
export type EbarimtStatus = z.infer<typeof EbarimtStatus>;

export const EbarimtSendDataResult = z.object({ success: z.boolean(), message: z.string().nullable() });
export type EbarimtSendDataResult = z.infer<typeof EbarimtSendDataResult>;
