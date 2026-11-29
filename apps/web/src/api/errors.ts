/** API-ийн алдаа. `message` нь хэрэглэгчид харуулах монгол текст. */
export class ApiRequestError extends Error {
  readonly status: number;
  readonly messages: string[];

  constructor(status: number, message: string | string[]) {
    const messages = (Array.isArray(message) ? message : [message]).filter(Boolean);
    super(messages.join('\n') || defaultMessageForStatus(status));
    this.name = 'ApiRequestError';
    this.status = status;
    this.messages = messages.length ? messages : [this.message];
  }
}

export function defaultMessageForStatus(status: number): string {
  if (status === 0) return 'Сервертэй холбогдож чадсангүй. Интернэт холболтоо шалгана уу.';
  if (status === 400) return 'Илгээсэн мэдээлэл буруу байна';
  if (status === 401) return 'Нэвтрэх шаардлагатай';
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
