import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { RegistryLookupResult } from '@sanhuu/shared';
import { detectPartnerType, INVALID_REGNO_MESSAGE, normalizeRegNo } from '../domain/regno';
import { notFoundResult, RegistryLookupClient } from './registry-lookup.client';

/** Олдсон үр дүнг 24 цаг санах ойд хадгална (олдоогүй/алдааг хадгалахгүй — дараа нь дахин оролдоно) */
export const REGISTRY_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
/** Санах ойн дээд хэмжээ — хэтэрвэл хамгийн эртний бичлэгийг хаяна */
export const REGISTRY_CACHE_MAX_ENTRIES = 5_000;

@Injectable()
export class RegistryLookupService {
  private readonly logger = new Logger(RegistryLookupService.name);
  private readonly cache = new Map<string, { result: RegistryLookupResult; expiresAt: number }>();
  /** Тестэд солих боломжтой цаг */
  now: () => number = () => Date.now();

  constructor(private readonly client: RegistryLookupClient) {}

  /** Регистрийн хэлбэр буруу бол 400. Гадны сервисийн алдаа/timeout → found=false (хэзээ ч шидэхгүй). */
  async lookup(rawRegNo: unknown): Promise<RegistryLookupResult> {
    const regNo = typeof rawRegNo === 'string' ? normalizeRegNo(rawRegNo) : null;
    if (regNo === null) throw new BadRequestException('Регистрийн дугаар оруулна уу');
    if (!detectPartnerType(regNo)) throw new BadRequestException(INVALID_REGNO_MESSAGE);

    const cached = this.cache.get(regNo);
    if (cached) {
      if (cached.expiresAt > this.now()) return cached.result;
      this.cache.delete(regNo);
    }

    let result: RegistryLookupResult;
    try {
      const parsed = RegistryLookupResult.safeParse(await this.client.lookup(regNo));
      result = parsed.success ? { ...parsed.data, registrationNumber: regNo } : notFoundResult(regNo);
      if (result.found && !result.name) result = notFoundResult(regNo);
    } catch (err) {
      this.logger.warn(`Registry lookup client error for ${regNo}: ${String((err as Error)?.message ?? err)}`);
      return notFoundResult(regNo);
    }

    if (result.found) this.remember(regNo, result);
    return result;
  }

  /** Тест/админд: санах ойг цэвэрлэнэ */
  clearCache(): void {
    this.cache.clear();
  }

  private remember(regNo: string, result: RegistryLookupResult): void {
    if (this.cache.size >= REGISTRY_CACHE_MAX_ENTRIES) {
      // Map нь оруулсан дарааллаа хадгална — эхнийх нь хамгийн эртний
      for (const oldest of this.cache.keys()) {
        this.cache.delete(oldest);
        break;
      }
    }
    this.cache.set(regNo, { result, expiresAt: this.now() + REGISTRY_CACHE_TTL_MS });
  }
}
