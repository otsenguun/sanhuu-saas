import type { QpayDeeplink } from '@sanhuu/shared';

/**
 * QPay merchant API (v2)-ийн adapter. Nest DI token — тестэд `overrideProvider(QpayClient)`-оор хуурамчаар сольно.
 * Хэрэгжүүлэлт алдааг `QpayError` (монгол мессежтэй) болгож шиднэ.
 */
export abstract class QpayClient {
  /** `POST /v2/invoice` */
  abstract createInvoice(input: QpayCreateInvoiceInput): Promise<QpayInvoiceResult>;
  /** `POST /v2/payment/check` (object_type=INVOICE) — төлбөрийн ЦОРЫН ГАНЦ итгэх эх сурвалж */
  abstract checkPayment(qpayInvoiceId: string): Promise<QpayPaymentCheckResult>;
}

export interface QpayCreateInvoiceInput {
  /** Манай талын давтагдашгүй дугаар (`sender_invoice_no`) — billing invoice-ийн id */
  senderInvoiceNo: string;
  /** `invoice_receiver_code` */
  receiverCode: string;
  description: string;
  /** "99000.00" — MNT */
  amount: string;
  callbackUrl: string;
}

export interface QpayInvoiceResult {
  invoiceId: string;
  qrText: string | null;
  qrImage: string | null;
  paymentUrl: string | null;
  deeplinks: QpayDeeplink[];
}

export interface QpayPaymentRow {
  paymentId: string;
  /** 'PAID' | 'FAILED' | 'REFUNDED' ... (том үсгээр) */
  status: string;
  /** "99000.00" */
  amount: string;
  currency: string;
  paidAt: string | null;
  /** QPay-ийн эх мөр (payments.raw_payload) */
  raw: unknown;
}

export interface QpayPaymentCheckResult {
  count: number;
  rows: QpayPaymentRow[];
}

export type QpayErrorKind = 'not_configured' | 'unavailable' | 'auth_failed' | 'rejected' | 'bad_response';

/** Хэрэглэгчид харуулж болох монгол мессежтэй алдаа (нууц утга агуулахгүй) */
export class QpayError extends Error {
  constructor(
    readonly kind: QpayErrorKind,
    message: string,
    readonly httpStatus?: number,
  ) {
    super(message);
    this.name = 'QpayError';
  }
}

export const QPAY_MESSAGES = {
  not_configured: 'Төлбөрийн систем (QPay) тохируулагдаагүй байна. Системийн админд хандана уу.',
  timeout: 'QPay-ээс хариу ирсэнгүй (хугацаа хэтэрлээ). Түр хүлээгээд дахин оролдоно уу.',
  network: 'QPay-тэй холбогдож чадсангүй. Түр хүлээгээд дахин оролдоно уу.',
  auth_failed: 'QPay-д нэвтэрч чадсангүй. Merchant тохиргоог шалгана уу.',
  rejected: 'QPay хүсэлтийг хүлээж авсангүй',
  bad_response: 'QPay-ийн хариу танигдаагүй бүтэцтэй байна',
} as const;
