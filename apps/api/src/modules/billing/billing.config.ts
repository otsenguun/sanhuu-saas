/**
 * Billing модулийн env тохиргоо. ConfigModule .env-ийг process.env руу ачаалсны дараа (дуудах үед) уншина.
 * Нууц утгуудыг (нууц үг, secret) хэзээ ч log-д бичихгүй.
 */
export const DEFAULT_QPAY_BASE_URL = 'https://merchant-sandbox.qpay.mn';
/** Төлөгдөөгүй нэхэмжлэх энэ хугацааны дараа expired болно (төлбөр хожуу орвол ч хүлээн авна) */
export const INVOICE_TTL_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_LIFECYCLE_INTERVAL_MS = 60 * 60 * 1000;
/** Нэг нэхэмжлэхийг QPay-ээс дахин шалгах хамгийн бага завсар (polling-оос QPay-г хамгаална) */
export const DEFAULT_POLL_MIN_INTERVAL_MS = 4_000;
/** QPay-ийн `invoice_receiver_code` — sandbox жишээнд 'terminal'. Албан ёсны баримтаас шалгана. */
export const DEFAULT_QPAY_RECEIVER_CODE = 'terminal';

export interface QpayConfig {
  baseUrl: string;
  username: string;
  password: string;
  invoiceCode: string;
}

const env = (name: string): string | undefined => {
  const v = process.env[name]?.trim();
  return v ? v : undefined;
};

/** Бүрэн тохируулаагүй бол null (checkout 503 буцаана) */
export function qpayConfig(): QpayConfig | null {
  const username = env('QPAY_USERNAME');
  const password = env('QPAY_PASSWORD');
  const invoiceCode = env('QPAY_INVOICE_CODE');
  if (!username || !password || !invoiceCode) return null;
  return {
    baseUrl: (env('QPAY_BASE_URL') ?? DEFAULT_QPAY_BASE_URL).replace(/\/+$/, ''),
    username,
    password,
    invoiceCode,
  };
}

/** Callback URL-ийн суурь (жишээ: https://api.sanhuu.mn). Төгсгөлийн '/'-гүй, '/api'-гүй. */
export function publicApiUrl(): string | null {
  return env('PUBLIC_API_URL')?.replace(/\/+$/, '') ?? null;
}

/** HMAC secret — 16+ тэмдэгт. Тохируулаагүй бол null (checkout 503, callback 403). */
export function callbackSecret(): string | null {
  const s = env('BILLING_CALLBACK_SECRET');
  return s && s.length >= 16 ? s : null;
}

export function qpayReceiverCode(): string {
  return env('QPAY_RECEIVER_CODE') ?? DEFAULT_QPAY_RECEIVER_CODE;
}

export function qpayTimeoutMs(): number {
  const n = Number(env('QPAY_TIMEOUT_MS') ?? 10_000);
  return Number.isFinite(n) && n > 0 ? n : 10_000;
}

/** Lifecycle job-ийн завсар. 0 → идэвхгүй. NODE_ENV=test үед үргэлж идэвхгүй. */
export function lifecycleIntervalMs(): number {
  if (process.env.NODE_ENV === 'test') return 0;
  const n = Number(env('BILLING_LIFECYCLE_INTERVAL_MS') ?? DEFAULT_LIFECYCLE_INTERVAL_MS);
  return Number.isFinite(n) && n >= 0 ? n : DEFAULT_LIFECYCLE_INTERVAL_MS;
}

/** Operator-ын (манай SaaS-ийн) e-barimt тохиргоо. PLATFORM_EBARIMT_POSAPI_URL байхгүй бол null (feature идэвхгүй). */
export interface PlatformEbarimtConfig {
  baseUrl: string;
  merchantTin: string | null;
  districtCode: string | null;
  branchNo: string;
  posNo: string;
  classificationCode: string | null;
  measureUnit: string;
  vatPayer: boolean;
  /** Заавал шаардлагатай утга дутсан талбарууд (хоосон бол тохиргоо бүрэн) */
  missing: string[];
}

export function platformEbarimtConfig(): PlatformEbarimtConfig | null {
  const baseUrl = env('PLATFORM_EBARIMT_POSAPI_URL');
  if (!baseUrl) return null;
  const merchantTin = env('PLATFORM_EBARIMT_MERCHANT_TIN') ?? null;
  const districtCode = env('PLATFORM_EBARIMT_DISTRICT_CODE') ?? null;
  const classificationCode = env('PLATFORM_EBARIMT_CLASSIFICATION_CODE') ?? null;
  const missing = [
    ...(merchantTin ? [] : ['PLATFORM_EBARIMT_MERCHANT_TIN']),
    ...(districtCode ? [] : ['PLATFORM_EBARIMT_DISTRICT_CODE']),
    ...(classificationCode ? [] : ['PLATFORM_EBARIMT_CLASSIFICATION_CODE']),
  ];
  return {
    baseUrl,
    merchantTin,
    districtCode,
    branchNo: env('PLATFORM_EBARIMT_BRANCH_NO') ?? '001',
    posNo: env('PLATFORM_EBARIMT_POS_NO') ?? '001',
    classificationCode,
    measureUnit: env('PLATFORM_EBARIMT_MEASURE_UNIT') ?? 'ш',
    vatPayer: !/^(false|0|no)$/i.test(env('PLATFORM_EBARIMT_VAT_PAYER') ?? 'true'),
    missing,
  };
}
