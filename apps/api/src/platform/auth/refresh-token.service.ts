import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gt, isNull, ne, sql } from 'drizzle-orm';
import { DbService, type Tx } from '../../db/db.service';
import { refreshTokens } from '../../db/schema/platform';
import { refreshTtlDays } from '../platform.config';

export interface IssuedRefreshToken {
  /** Cookie-д илгээх түүхий утга (DB-д хадгалахгүй) */
  token: string;
  expiresAt: Date;
}

const REFRESH_INVALID = 'Нэвтрэлтийн хугацаа дууссан. Дахин нэвтэрнэ үү';

export function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/**
 * Refresh token: 32 санамсаргүй байт (base64url). DB-д зөвхөн sha256 hash.
 * Refresh бүрт rotate хийнэ; аль хэдийн revoke хийгдсэн токеныг дахин ашиглавал
 * (reuse detection) тухайн хэрэглэгчийн бүх токеныг хүчингүй болгоно.
 */
@Injectable()
export class RefreshTokenService {
  private readonly logger = new Logger(RefreshTokenService.name);

  constructor(private readonly dbs: DbService) {}

  async issue(userId: string, tx?: Tx): Promise<IssuedRefreshToken> {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + refreshTtlDays() * 24 * 60 * 60 * 1000);
    await (tx ?? this.dbs.db).insert(refreshTokens).values({
      userId,
      tokenHash: hashRefreshToken(token),
      expiresAt,
    });
    return { token, expiresAt };
  }

  /** Хуучин токеныг revoke хийж шинийг олгоно. Амжилтгүй бол 401. */
  async rotate(token: string): Promise<{ userId: string } & IssuedRefreshToken> {
    const tokenHash = hashRefreshToken(token);
    const result = await this.dbs.db.transaction(async (tx) => {
      const [current] = await tx
        .update(refreshTokens)
        .set({ revokedAt: sql`now()` })
        .where(
          and(
            eq(refreshTokens.tokenHash, tokenHash),
            isNull(refreshTokens.revokedAt),
            gt(refreshTokens.expiresAt, sql`now()`),
          ),
        )
        .returning({ userId: refreshTokens.userId });
      if (current) {
        const issued = await this.issue(current.userId, tx);
        return { ok: true as const, userId: current.userId, ...issued };
      }
      const [existing] = await tx
        .select({ userId: refreshTokens.userId, revokedAt: refreshTokens.revokedAt })
        .from(refreshTokens)
        .where(eq(refreshTokens.tokenHash, tokenHash));
      return { ok: false as const, reusedByUserId: existing?.revokedAt ? existing.userId : null };
    });

    if (result.ok) return { userId: result.userId, token: result.token, expiresAt: result.expiresAt };
    if (result.reusedByUserId) {
      this.logger.warn(`Refresh token reuse detected for user ${result.reusedByUserId}; revoking all sessions`);
      await this.revokeAllForUser(result.reusedByUserId);
    }
    throw new UnauthorizedException(REFRESH_INVALID);
  }

  async revoke(token: string): Promise<void> {
    await this.dbs.db
      .update(refreshTokens)
      .set({ revokedAt: sql`now()` })
      .where(and(eq(refreshTokens.tokenHash, hashRefreshToken(token)), isNull(refreshTokens.revokedAt)));
  }

  /** keepToken өгвөл тухайн (cookie-ийн) токеныг үлдээж бусдыг revoke хийнэ */
  async revokeAllForUser(userId: string, keepToken?: string): Promise<void> {
    await this.dbs.db
      .update(refreshTokens)
      .set({ revokedAt: sql`now()` })
      .where(
        and(
          eq(refreshTokens.userId, userId),
          isNull(refreshTokens.revokedAt),
          keepToken ? ne(refreshTokens.tokenHash, hashRefreshToken(keepToken)) : undefined,
        ),
      );
  }
}

export { REFRESH_INVALID };
