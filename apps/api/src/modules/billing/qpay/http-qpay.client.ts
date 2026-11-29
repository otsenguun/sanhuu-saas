import { Injectable, Logger } from '@nestjs/common';
import type { QpayDeeplink } from '@sanhuu/shared';
import Decimal from 'decimal.js';
import { type QpayConfig, qpayConfig, qpayTimeoutMs } from '../billing.config';
import {
  QpayClient,
  type QpayCreateInvoiceInput,
  QpayError,
  type QpayInvoiceResult,
  type QpayPaymentCheckResult,
  type QpayPaymentRow,
  QPAY_MESSAGES,
} from './qpay.client';

/** Токены хугацаа дуусахаас өмнө шинэчлэх нөөц хугацаа */
const TOKEN_SKEW_MS = 60_000;
/** `expires_in` танигдахгүй үед */
const FALLBACK_TOKEN_TTL_MS = 5 * 60_000;

interface TokenState {
  access: string;
  accessExpiresAt: number;
  refresh: string | null;
  refreshExpiresAt: number;
}

interface HttpResult {
  status: number;
  ok: boolean;
  body: unknown;
}

/**
 * QPay merchant API v2 (https://developer.qpay.mn):
 *   POST {base}/v2/auth/token     Basic base64(username:password)  → { access_token, expires_in, refresh_token, refresh_expires_in }
 *   POST {base}/v2/auth/refresh   Bearer <refresh_token>           → дээрхтэй ижил
 *   POST {base}/v2/invoice        { invoice_code, sender_invoice_no, invoice_receiver_code, invoice_description,
 *                                   amount, callback_url } → { invoice_id, qr_text, qr_image, qPay_shortUrl, urls[] }
 *   POST {base}/v2/payment/check  { object_type: 'INVOICE', object_id, offset } → { count, paid_amount, rows[] }
 *
 * АНХААР: талбарын нэр, `expires_in`-ийн утга (QPay unix timestamp (сек) буцаадаг гэж үзсэн; бага тоо бол
 * үргэлжлэх хугацаа гэж тооцно), callback-ийн HTTP method-ийг production-оос өмнө QPay-ийн албан ёсны
 * merchant баримт бичигтэй тулгаж шалгана. Хариуг хамгаалалттайгаар задлана.
 *
 * Токеныг санах ойд хадгалж, хугацаа дуусахаас өмнө refresh (бүтэлгүйтвэл дахин нэвтэрнэ); 401 ирвэл нэг удаа
 * токенгүйгээр дахин оролдоно. Хүсэлт бүр timeout-тэй. Нууц үг, токен, хариуны body-г log-д бичихгүй.
 */
@Injectable()
export class HttpQpayClient extends QpayClient {
  private readonly logger = new Logger(HttpQpayClient.name);
  private token: TokenState | null = null;
  private tokenInFlight: Promise<string> | null = null;
  /** Тестэд солих боломжтой */
  timeoutMs = qpayTimeoutMs();
  now: () => number = () => Date.now();
  configProvider: () => QpayConfig | null = qpayConfig;

  async createInvoice(input: QpayCreateInvoiceInput): Promise<QpayInvoiceResult> {
    const cfg = this.config();
    const body = await this.authorized(cfg, '/v2/invoice', {
      invoice_code: cfg.invoiceCode,
      sender_invoice_no: input.senderInvoiceNo,
      invoice_receiver_code: input.receiverCode,
      invoice_description: input.description,
      // QPay JSON number хүлээж авна; MNT бүхэл/2 оронтой дүн тул Decimal → number хөрвүүлэлт яг байна
      amount: new Decimal(input.amount).toNumber(),
      callback_url: input.callbackUrl,
    });
    return mapInvoiceResponse(body);
  }

  async checkPayment(qpayInvoiceId: string): Promise<QpayPaymentCheckResult> {
    const cfg = this.config();
    const body = await this.authorized(cfg, '/v2/payment/check', {
      object_type: 'INVOICE',
      object_id: qpayInvoiceId,
      offset: { page_number: 1, page_limit: 100 },
    });
    return mapPaymentCheck(body);
  }

  /** Тест/админд: санах ойн токеныг хаяна */
  resetToken(): void {
    this.token = null;
  }

  // ---------------------------------------------------------------- internals

  private config(): QpayConfig {
    const cfg = this.configProvider();
    if (!cfg) throw new QpayError('not_configured', QPAY_MESSAGES.not_configured);
    return cfg;
  }

  private async authorized(cfg: QpayConfig, path: string, payload: unknown, retried = false): Promise<unknown> {
    const access = await this.accessToken(cfg);
    const res = await this.send(cfg, path, { authorization: `Bearer ${access}` }, payload);
    if (res.status === 401 && !retried) {
      this.token = null;
      return this.authorized(cfg, path, payload, true);
    }
    if (!res.ok) {
      this.logger.warn(`QPay ${path} HTTP ${res.status}${errorCodeOf(res.body)}`);
      throw new QpayError('rejected', `${QPAY_MESSAGES.rejected} (HTTP ${res.status})`, res.status);
    }
    return res.body;
  }

  private accessToken(cfg: QpayConfig): Promise<string> {
    const t = this.token;
    if (t && t.accessExpiresAt - TOKEN_SKEW_MS > this.now()) return Promise.resolve(t.access);
    // Зэрэг ирсэн хүсэлтүүд нэг л токен авна
    this.tokenInFlight ??= this.obtainToken(cfg).finally(() => {
      this.tokenInFlight = null;
    });
    return this.tokenInFlight;
  }

  private async obtainToken(cfg: QpayConfig): Promise<string> {
    const t = this.token;
    if (t?.refresh && t.refreshExpiresAt - TOKEN_SKEW_MS > this.now()) {
      try {
        const res = await this.send(cfg, '/v2/auth/refresh', { authorization: `Bearer ${t.refresh}` });
        if (res.ok) return this.storeToken(res.body);
        this.logger.warn(`QPay token refresh HTTP ${res.status}; re-authenticating`);
      } catch (err) {
        this.logger.warn(`QPay token refresh failed (${(err as Error).message}); re-authenticating`);
      }
    }
    const basic = Buffer.from(`${cfg.username}:${cfg.password}`).toString('base64');
    const res = await this.send(cfg, '/v2/auth/token', { authorization: `Basic ${basic}` });
    if (!res.ok) {
      this.token = null;
      this.logger.error(`QPay auth HTTP ${res.status}`);
      throw new QpayError('auth_failed', QPAY_MESSAGES.auth_failed, res.status);
    }
    return this.storeToken(res.body);
  }

  private storeToken(body: unknown): string {
    const b = asRecord(body);
    const access = typeof b?.access_token === 'string' ? b.access_token : '';
    if (!access) {
      this.token = null;
      throw new QpayError('bad_response', QPAY_MESSAGES.bad_response);
    }
    const now = this.now();
    const refresh = typeof b?.refresh_token === 'string' && b.refresh_token ? b.refresh_token : null;
    this.token = {
      access,
      accessExpiresAt: expiryOf(b?.expires_in, now, FALLBACK_TOKEN_TTL_MS),
      refresh,
      refreshExpiresAt: refresh ? expiryOf(b?.refresh_expires_in, now, 0) : 0,
    };
    return access;
  }

  /** JSON POST, timeout-тэй. Сүлжээ/timeout алдаа → QpayError('unavailable'). Хариуг JSON болгож (чадахгүй бол null). */
  private async send(
    cfg: QpayConfig,
    path: string,
    headers: Record<string, string>,
    payload?: unknown,
  ): Promise<HttpResult> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
    try {
      const res = await fetch(`${cfg.baseUrl}${path}`, {
        method: 'POST',
        headers: { accept: 'application/json', 'content-type': 'application/json', ...headers },
        body: payload === undefined ? undefined : JSON.stringify(payload),
        signal: ctrl.signal,
      });
      const text = await res.text();
      let body: unknown = null;
      if (text) {
        try {
          body = JSON.parse(text);
        } catch {
          body = null;
        }
      }
      return { status: res.status, ok: res.ok, body };
    } catch (err) {
      if (err instanceof QpayError) throw err;
      const timedOut = ctrl.signal.aborted;
      this.logger.warn(
        `QPay ${path} ${timedOut ? `timeout after ${this.timeoutMs}ms` : `network error: ${(err as Error)?.message ?? err}`}`,
      );
      throw new QpayError('unavailable', timedOut ? QPAY_MESSAGES.timeout : QPAY_MESSAGES.network);
    } finally {
      clearTimeout(timer);
    }
  }
}

// ---------------------------------------------------------------- response mapping (exported for tests)

const asRecord = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);

/** QPay-ийн алдааны код (жишээ: "INVOICE_CODE_INVALID") — богино, нууц агуулахгүй хэсгийг л log-д */
function errorCodeOf(body: unknown): string {
  const b = asRecord(body);
  const code = str(b?.error) ?? str(b?.message);
  return code ? ` (${code.slice(0, 120)})` : '';
}

/** `expires_in`: unix timestamp (сек) эсвэл үргэлжлэх хугацаа (сек) */
export function expiryOf(value: unknown, now: number, fallbackMs: number): number {
  const n = typeof value === 'string' ? Number(value) : typeof value === 'number' ? value : NaN;
  if (!Number.isFinite(n) || n <= 0) return now + fallbackMs;
  return n > 1_000_000_000 ? n * 1000 : now + n * 1000;
}

export function mapInvoiceResponse(body: unknown): QpayInvoiceResult {
  const b = asRecord(body);
  const invoiceId = str(b?.invoice_id);
  if (!b || !invoiceId) throw new QpayError('bad_response', QPAY_MESSAGES.bad_response);
  const deeplinks: QpayDeeplink[] = [];
  if (Array.isArray(b.urls)) {
    for (const u of b.urls) {
      const r = asRecord(u);
      const name = str(r?.name);
      const link = str(r?.link);
      if (name && link) deeplinks.push({ name, link, description: str(r?.description), logo: str(r?.logo) });
    }
  }
  return {
    invoiceId,
    qrText: str(b.qr_text),
    qrImage: str(b.qr_image),
    paymentUrl: str(b.qPay_shortUrl) ?? str(b.qpay_shortUrl),
    deeplinks,
  };
}

export function mapPaymentCheck(body: unknown): QpayPaymentCheckResult {
  const b = asRecord(body);
  if (!b) throw new QpayError('bad_response', QPAY_MESSAGES.bad_response);
  const rows: QpayPaymentRow[] = [];
  if (Array.isArray(b.rows)) {
    for (const raw of b.rows) {
      const r = asRecord(raw);
      const paymentId = r?.payment_id;
      const id = typeof paymentId === 'number' || typeof paymentId === 'string' ? String(paymentId).trim() : '';
      const amount = toMoney(r?.payment_amount);
      if (!r || !id || amount === null) continue;
      rows.push({
        paymentId: id,
        status: String(r.payment_status ?? '').toUpperCase(),
        amount,
        currency: (str(r.payment_currency) ?? 'MNT').toUpperCase(),
        paidAt: str(r.payment_date),
        raw: r,
      });
    }
  }
  const count = typeof b.count === 'number' ? b.count : rows.length;
  return { count, rows };
}

function toMoney(v: unknown): string | null {
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  try {
    const d = new Decimal(v);
    return d.isFinite() && d.gte(0) ? d.toFixed(2) : null;
  } catch {
    return null;
  }
}
