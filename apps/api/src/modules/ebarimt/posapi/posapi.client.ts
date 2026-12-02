/**
 * ====================================================================================================
 * АНХААР / VERIFY BEFORE PRODUCTION
 * Доорх талбарын нэр, код (taxType, payment code, type), endpoint-ууд болон "SaaS-аас merchant бүрийн PosAPI
 * үйлчилгээ рүү дуудах" хостинг/операторын загвар нь түгээмэл баримтжуулсан PosAPI 3.0 REST үйлчилгээнд тулгуурласан
 * ТААМАГЛАЛ болно. Production-д гаргахаас өмнө Татварын ерөнхий газрын албан ёсны PosAPI 3.0 баримт бичиг болон
 * ТЕГ-тай (оператор/нэгдсэн сервисээр дамжуулах эрх, лиценз) заавал тулгаж баталгаажуулна.
 * ====================================================================================================
 */

export type PosTaxTypeCode = 'VAT_ABLE' | 'VAT_FREE' | 'VAT_ZERO' | 'NOT_VAT';

/** Дүнгүүд numeric string; wire руу гарахдаа HTTP client тоо болгон хөрвүүлнэ */
export interface PosReceiptItem {
  name: string;
  barCode?: string;
  barCodeType?: string;
  classificationCode: string;
  measureUnit: string;
  qty: string;
  unitPrice: string;
  totalAmount: string;
  totalVAT: string;
  totalCityTax: string;
}

export interface PosReceiptGroup {
  totalAmount: string;
  taxType: PosTaxTypeCode;
  merchantTin: string;
  totalVAT: string;
  totalCityTax: string;
  items: PosReceiptItem[];
}

export interface PosPayment {
  code: 'CASH' | 'PAYMENT_CARD';
  status: 'PAID';
  paidAmount: string;
}

export interface PosReceiptPayload {
  totalAmount: string;
  totalVAT: string;
  totalCityTax: string;
  districtCode: string;
  merchantTin: string;
  branchNo: string;
  posNo: string;
  customerTin?: string;
  consumerNo?: string;
  type: 'B2C_RECEIPT' | 'B2B_RECEIPT';
  billIdSuffix: string;
  receipts: PosReceiptGroup[];
  payments: PosPayment[];
}

export interface PosReceiptResponse {
  /** ДДТД */
  id: string;
  lottery?: string | null;
  qrData?: string | null;
  status: string;
  message?: string | null;
  date: string;
}

export interface PosInfo {
  operatorName: string | null;
  operatorTin: string | null;
  lastSentDate: string | null;
  leftLotteries: number | null;
  raw?: unknown;
}

export interface PosSendDataResult {
  success: boolean;
  message: string | null;
}

export interface PosApiConfig {
  baseUrl: string;
  /** true бол URL allow-list шалгахгүй — зөвхөн env-ээс ирсэн operator-ын URL-д (tenant-ийн оруулсанд хэзээ ч биш) */
  trusted?: boolean;
}

/** PosAPI-аас ирсэн/холболтын алдаа. `message` нь хэрэглэгчид харуулах Монгол текст (нууц мэдээлэлгүй). */
export class PosApiError extends Error {
  constructor(
    message: string,
    readonly retriable = true,
  ) {
    super(message);
    this.name = 'PosApiError';
  }
}

/**
 * PosAPI 3.0 adapter. Nest DI token — тестэд `overrideProvider(PosApiClient)`-оор хуурамчаар сольно.
 * Алдааг `PosApiError`-оор шидэнэ.
 */
export abstract class PosApiClient {
  abstract createReceipt(cfg: PosApiConfig, payload: PosReceiptPayload): Promise<PosReceiptResponse>;
  abstract returnReceipt(cfg: PosApiConfig, input: { id: string; date: string }): Promise<void>;
  abstract getInfo(cfg: PosApiConfig): Promise<PosInfo>;
  abstract sendData(cfg: PosApiConfig): Promise<PosSendDataResult>;
}

/** Худалдан авагчийн регистрээс ТТД олох (заавал биш). Олдохгүй/алдаа бол null — хэзээ ч шидэхгүй. */
export abstract class TinLookupClient {
  abstract resolve(regNo: string): Promise<string | null>;
}
