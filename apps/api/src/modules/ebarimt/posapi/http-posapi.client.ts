import { Injectable, Logger } from '@nestjs/common';
import {
  PosApiClient,
  PosApiError,
  type PosApiConfig,
  type PosInfo,
  type PosReceiptPayload,
  type PosReceiptResponse,
  type PosSendDataResult,
  TinLookupClient,
} from './posapi.client';
import { isPosApiUrlAllowed, POSAPI_URL_NOT_ALLOWED } from './url-policy';

export const POSAPI_TIMEOUT_MS = 15_000;
export const TIN_LOOKUP_TIMEOUT_MS = 5_000;
export const DEFAULT_TIN_LOOKUP_URL = 'https://api.ebarimt.mn/api/info/check/getTinInfo';

const AMOUNT_KEYS = new Set(['totalAmount', 'totalVAT', 'totalCityTax', 'unitPrice', 'qty', 'paidAmount']);

/** Дотоод numeric-string дүнг PosAPI-ийн JSON тоо болгон хөрвүүлнэ (зөвхөн wire дээр) */
export function toWire(value: unknown, key = ''): unknown {
  if (Array.isArray(value)) return value.map((v) => toWire(v, key));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, toWire(v, k)]));
  }
  if (typeof value === 'string' && AMOUNT_KEYS.has(key)) return Number(value);
  return value;
}

/**
 * ТАМААГЛАЛ — албан ёсны PosAPI 3.0 баримттай тулгана (posapi.client.ts-ийн анхааруулгыг үз).
 * Merchant бүрийн PosAPI үйлчилгээ рүү (`baseUrl`) HTTP-ээр дуудна. Хүсэлт/хариуг лог-д бичихгүй.
 */
@Injectable()
export class HttpPosApiClient extends PosApiClient {
  private readonly logger = new Logger(HttpPosApiClient.name);
  timeoutMs = POSAPI_TIMEOUT_MS;

  async createReceipt(cfg: PosApiConfig, payload: PosReceiptPayload): Promise<PosReceiptResponse> {
    const r = asRecord(await this.call(cfg, 'POST', '/rest/receipt', toWire(payload)));
    const status = String(r.status ?? '');
    if (status.toUpperCase() !== 'SUCCESS' || !r.id) {
      throw new PosApiError(`PosAPI баримтыг хүлээж аваагүй: ${str(r.message) ?? (status || 'тодорхойгүй алдаа')}`, false);
    }
    return {
      id: String(r.id),
      lottery: str(r.lottery),
      qrData: str(r.qrData),
      status,
      message: str(r.message),
      date: String(r.date ?? new Date().toISOString().slice(0, 19).replace('T', ' ')),
    };
  }

  async returnReceipt(cfg: PosApiConfig, input: { id: string; date: string }): Promise<void> {
    const r = asRecord(await this.call(cfg, 'DELETE', '/rest/receipt', input));
    if (r.status !== undefined && String(r.status).toUpperCase() !== 'SUCCESS') {
      throw new PosApiError(`PosAPI баримтыг буцаахаас татгалзлаа: ${str(r.message) ?? String(r.status)}`, false);
    }
  }

  async getInfo(cfg: PosApiConfig): Promise<PosInfo> {
    const r = asRecord(await this.call(cfg, 'GET', '/rest/info'));
    const merchants = Array.isArray(r.merchants) ? asRecord(r.merchants[0]) : {};
    const lot = r.leftLotteries ?? r.leftLottery;
    return {
      operatorName: str(r.operatorName) ?? str(merchants.name),
      operatorTin: str(r.operatorTIN) ?? str(r.operatorTin) ?? str(merchants.tin),
      lastSentDate: str(r.lastSentDate),
      leftLotteries: lot != null && lot !== '' && !Number.isNaN(Number(lot)) ? Number(lot) : null,
      raw: r,
    };
  }

  async sendData(cfg: PosApiConfig): Promise<PosSendDataResult> {
    const r = asRecord(await this.call(cfg, 'GET', '/rest/sendData'));
    const status = r.status === undefined ? 'SUCCESS' : String(r.status).toUpperCase();
    return { success: status === 'SUCCESS' || r.success === true, message: str(r.message) };
  }

  private async call(cfg: PosApiConfig, method: string, path: string, body?: unknown): Promise<unknown> {
    // Хуучин (allow-list-ээс өмнө хадгалсан) тохиргоог ч энд дахин шалгана
    if (!cfg.trusted && !isPosApiUrlAllowed(cfg.baseUrl)) throw new PosApiError(POSAPI_URL_NOT_ALLOWED, false);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
    try {
      const res = await fetch(`${cfg.baseUrl.replace(/\/+$/, '')}${path}`, {
        method,
        // Зөвшөөрөгдсөн host өөр (дотоод) хаяг руу redirect хийхээс сэргийлнэ
        redirect: 'error',
        headers: { accept: 'application/json', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: ctrl.signal,
      });
      const text = await res.text();
      let json: unknown = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        /* JSON биш хариу */
      }
      if (!res.ok) {
        const msg = str(asRecord(json).message);
        this.logger.warn(`PosAPI ${method} ${path} HTTP ${res.status}`);
        throw new PosApiError(`PosAPI алдаа (HTTP ${res.status})${msg ? `: ${msg}` : ''}`, res.status >= 500);
      }
      return json;
    } catch (err) {
      if (err instanceof PosApiError) throw err;
      if (ctrl.signal.aborted) {
        this.logger.warn(`PosAPI ${method} ${path} timeout`);
        throw new PosApiError(`PosAPI хугацаандаа хариу өгсөнгүй (${Math.round(this.timeoutMs / 1000)} сек)`);
      }
      this.logger.warn(`PosAPI ${method} ${path} failed: ${(err as Error)?.name}`);
      throw new PosApiError('PosAPI үйлчилгээнд холбогдож чадсангүй — хаяг болон үйлчилгээний ажиллагааг шалгана уу');
    } finally {
      clearTimeout(timer);
    }
  }
}

/**
 * Регистр → ТТД. ТАМААГЛАЛ: `GET ${EBARIMT_TIN_LOOKUP_URL}?regNo=…` → `{ status: 200, data: <tin> }`.
 * Албан ёсны баримтаар баталгаажуулна. Ямар ч алдаа/тодорхойгүй хариуг null болгоно.
 */
@Injectable()
export class HttpTinLookupClient extends TinLookupClient {
  private readonly logger = new Logger(HttpTinLookupClient.name);
  readonly url = process.env.EBARIMT_TIN_LOOKUP_URL || DEFAULT_TIN_LOOKUP_URL;
  timeoutMs = TIN_LOOKUP_TIMEOUT_MS;

  async resolve(regNo: string): Promise<string | null> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
    try {
      const res = await fetch(`${this.url}?regNo=${encodeURIComponent(regNo)}`, {
        signal: ctrl.signal,
        headers: { accept: 'application/json' },
      });
      if (!res.ok) return null;
      const d = asRecord(await res.json()).data;
      const tin = typeof d === 'number' || typeof d === 'string' ? String(d) : str(asRecord(d).tin);
      return tin && /^\d{7,14}$/.test(tin) ? tin : null;
    } catch (err) {
      this.logger.warn(`TIN lookup failed: ${(err as Error)?.name}`);
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
}

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}
function str(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}
