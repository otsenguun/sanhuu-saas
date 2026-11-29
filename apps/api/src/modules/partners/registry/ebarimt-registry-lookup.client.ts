import { Injectable, Logger } from '@nestjs/common';
import type { RegistryLookupResult } from '@sanhuu/shared';
import { notFoundResult, RegistryLookupClient } from './registry-lookup.client';

export const DEFAULT_EBARIMT_INFO_URL = 'https://info.ebarimt.mn/rest/merchant/info';
export const REGISTRY_LOOKUP_TIMEOUT_MS = 5_000;

/**
 * e-barimt-ийн нээлттэй "merchant info" endpoint: GET `${EBARIMT_INFO_URL}?regno=<регистр>`.
 * Түгээмэл баримтжуулсан хариу: `{ "name": "...", "vatpayer": true, "citypayer": false, "found": true }`.
 *
 * АНХААР: endpoint-ийн хаяг, хариуны формат албан ёсны баримт бичигт тогтвортой тодорхойлогдоогүй;
 * production-д гаргахаас өмнө Татварын ерөнхий газрын (e-barimt / PosAPI 3.0) одоогийн баримт бичигтэй
 * тулгаж шалгах шаардлагатай (шинэ API-д regNo → TIN → info гэсэн 2 алхамтай байж болно).
 * Тиймээс хариуг хамгаалалттайгаар задлана: таамаглаагүй бүх зүйл → `found: false`.
 */
@Injectable()
export class EbarimtRegistryLookupClient extends RegistryLookupClient {
  private readonly logger = new Logger(EbarimtRegistryLookupClient.name);
  readonly baseUrl = process.env.EBARIMT_INFO_URL || DEFAULT_EBARIMT_INFO_URL;
  /** Тестэд богиносгож болно */
  timeoutMs = REGISTRY_LOOKUP_TIMEOUT_MS;

  async lookup(regNo: string): Promise<RegistryLookupResult> {
    const url = `${this.baseUrl}?regno=${encodeURIComponent(regNo)}`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
    try {
      const res = await fetch(url, { method: 'GET', headers: { accept: 'application/json' }, signal: ctrl.signal });
      if (!res.ok) {
        this.logger.warn(`Registry lookup HTTP ${res.status} for ${regNo}`);
        return notFoundResult(regNo);
      }
      const text = await res.text();
      let body: unknown;
      try {
        body = JSON.parse(text);
      } catch {
        this.logger.warn(`Registry lookup returned non-JSON for ${regNo}`);
        return notFoundResult(regNo);
      }
      return mapEbarimtInfo(regNo, body);
    } catch (err) {
      const reason = ctrl.signal.aborted ? `timeout after ${this.timeoutMs}ms` : String((err as Error)?.message ?? err);
      this.logger.warn(`Registry lookup failed for ${regNo}: ${reason}`);
      return notFoundResult(regNo);
    } finally {
      clearTimeout(timer);
    }
  }
}

/** e-barimt хариуг гэрээний бүтэц рүү хамгаалалттайгаар хөрвүүлнэ (буруу/дутуу бол found=false) */
export function mapEbarimtInfo(regNo: string, body: unknown): RegistryLookupResult {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return notFoundResult(regNo);
  const b = body as Record<string, unknown>;
  if (toBool(b.found) !== true) return notFoundResult(regNo);
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  if (!name) return notFoundResult(regNo);
  return {
    found: true,
    registrationNumber: regNo,
    name,
    isVatPayer: toBool(b.vatpayer),
    isCityTaxPayer: toBool(b.citypayer),
  };
}

function toBool(v: unknown): boolean | null {
  if (typeof v === 'boolean') return v;
  if (v === 'true' || v === 1) return true;
  if (v === 'false' || v === 0) return false;
  return null;
}
