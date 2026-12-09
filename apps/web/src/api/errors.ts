import {
  MODULE_NOT_IN_PLAN,
  PAYMENT_REQUIRED_STATUS,
  SUBSCRIPTION_READ_ONLY_MESSAGE,
  moduleNotInPlanMessage,
  type BillingModuleCode,
} from '@sanhuu/shared';

/** API-ийн алдаа. `message` нь хэрэглэгчид харуулах монгол текст. */
export class ApiRequestError extends Error {
  readonly status: number;
  readonly messages: string[];
  /** Серверийн `error` талбар (жишээ нь MODULE_NOT_IN_PLAN) */
  readonly code?: string;
  /** Серверийн хариуны JSON body (жишээ нь 400-ийн DataImportResult) */
  body?: unknown;

  constructor(status: number, message: string | string[], code?: string) {
    const messages = (Array.isArray(message) ? message : [message]).filter(Boolean);
    super(messages.join('\n') || defaultMessageForStatus(status));
    this.name = 'ApiRequestError';
    this.status = status;
    this.code = code;
    this.messages = messages.length ? messages : [this.message];
  }
}

export function defaultMessageForStatus(status: number): string {
  if (status === 0) return 'Сервертэй холбогдож чадсангүй. Интернэт холболтоо шалгана уу.';
  if (status === 400) return 'Илгээсэн мэдээлэл буруу байна';
  if (status === 401) return 'Нэвтрэх шаардлагатай';
  if (status === PAYMENT_REQUIRED_STATUS) return SUBSCRIPTION_READ_ONLY_MESSAGE;
  if (status === 403) return 'Энэ үйлдлийг хийх эрх танд байхгүй';
  if (status === 404) return 'Хайсан мэдээлэл олдсонгүй';
  if (status === 409) return 'Мэдээлэл давхцаж байна';
  if (status === 422) return 'Мэдээллийг боловсруулах боломжгүй';
  if (status === 429) return 'Хэт олон хүсэлт илгээлээ. Түр хүлээгээд дахин оролдоно уу.';
  if (status >= 500) return 'Серверийн алдаа гарлаа. Дахин оролдоно уу.';
  return 'Алдаа гарлаа';
}

/** Ямар ч алдаанаас хэрэглэгчид харуулах текст гаргана */
export function errorMessage(err: unknown): string {
  if (!err) return '';
  if (err instanceof ApiRequestError) return err.message;
  if (err instanceof Error && err.message) return err.message;
  return 'Алдаа гарлаа';
}

export const isApiError = (err: unknown, status?: number): err is ApiRequestError =>
  err instanceof ApiRequestError && (status === undefined || err.status === status);

/** 402: захиалгын хугацаа дууссан — компани зөвхөн унших горимд (бичих хүсэлт хориглогдсон) */
export class PaymentRequiredError extends ApiRequestError {
  constructor(message: string | string[] = SUBSCRIPTION_READ_ONLY_MESSAGE) {
    super(PAYMENT_REQUIRED_STATUS, message);
    this.name = 'PaymentRequiredError';
  }
}

/** HTTP статус + серверийн мессежээс төрөлжсөн алдаа (402 → PaymentRequiredError) */
export function createApiError(status: number, message: string | string[], code?: string): ApiRequestError {
  return status === PAYMENT_REQUIRED_STATUS ? new PaymentRequiredError(message) : new ApiRequestError(status, message, code);
}

export const isPaymentRequired = (err: unknown): err is ApiRequestError =>
  err instanceof ApiRequestError && err.status === PAYMENT_REQUIRED_STATUS;

/** 403 MODULE_NOT_IN_PLAN: модуль багцад ороогүй тул бичих боломжгүй */
export class ModuleNotInPlanError extends ApiRequestError {
  constructor(module: BillingModuleCode, message?: string | string[]) {
    super(403, message ?? moduleNotInPlanMessage(module), MODULE_NOT_IN_PLAN);
    this.name = 'ModuleNotInPlanError';
  }
}

export const isModuleNotInPlan = (err: unknown): err is ApiRequestError =>
  err instanceof ApiRequestError && err.status === 403 && err.code === MODULE_NOT_IN_PLAN;
