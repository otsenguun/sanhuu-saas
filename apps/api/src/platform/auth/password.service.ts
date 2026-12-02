import { BadRequestException, Injectable } from '@nestjs/common';
import { hash, verify } from '@node-rs/argon2';
import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import {
  AuditAction,
  type ChangePasswordInput,
  type ForgotPasswordInput,
  PASSWORD_RESET_TTL_MINUTES,
  type ResetPasswordInput,
} from '@sanhuu/shared';
import { DbService } from '../../db/db.service';
import { passwordResetTokens, refreshTokens, users } from '../../db/schema/platform';
import { AuditService } from '../audit/audit.service';
import { MailService } from '../mail/mail.service';
import { passwordChangedEmail, passwordResetEmail } from '../mail/mail.templates';
import { AuthThrottleService } from './auth-throttle.service';
import { normalizeEmail } from './auth.service';
import type { RequestInfo } from './mfa.service';
import { RefreshTokenService } from './refresh-token.service';

const RESET_INVALID = 'Сэргээх холбоос буруу эсвэл хугацаа дууссан байна';
const WRONG_CURRENT = 'Одоогийн нууц үг буруу байна';

function sha256Hex(s: string): string {
  return createHash('sha256').update(s, 'utf8').digest('hex');
}

@Injectable()
export class PasswordService {
  constructor(
    private readonly dbs: DbService,
    private readonly audit: AuditService,
    private readonly throttle: AuthThrottleService,
    private readonly refreshTokens: RefreshTokenService,
    private readonly mail: MailService,
  ) {}

  /** Үргэлж амжилттай буцна (имэйл бүртгэлтэй эсэхийг ИЛчлэхгүй); хэт олон хүсэлтэд л 429 */
  async forgot(input: ForgotPasswordInput, info: RequestInfo): Promise<void> {
    const email = normalizeEmail(input.email);
    await this.throttle.assertResetAllowed(email, info.ip);
    const [user] = await this.dbs.db
      .select({ id: users.id, isActive: users.isActive })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);
    await this.audit.record({
      action: AuditAction.passwordResetRequested,
      userId: user?.id,
      meta: { email },
      ...info,
    });
    if (!user?.isActive) return;

    const token = randomBytes(32).toString('base64url');
    await this.dbs.db.transaction(async (tx) => {
      await tx
        .update(passwordResetTokens)
        .set({ usedAt: sql`now()` })
        .where(and(eq(passwordResetTokens.userId, user.id), isNull(passwordResetTokens.usedAt)));
      await tx.insert(passwordResetTokens).values({
        userId: user.id,
        tokenHash: sha256Hex(token),
        expiresAt: new Date(Date.now() + PASSWORD_RESET_TTL_MINUTES * 60_000),
      });
    });
    // Commit-ийн дараа, хүлээлгүй: хариуны хугацаагаар бүртгэл байгааг таалгахгүй (send throw хийхгүй)
    void this.mail.send(passwordResetEmail(email, token, PASSWORD_RESET_TTL_MINUTES));
  }

  async reset(input: ResetPasswordInput, info: RequestInfo): Promise<void> {
    const passwordHash = await hash(input.password);
    const email = await this.dbs.db.transaction(async (tx) => {
      const [t] = await tx
        .update(passwordResetTokens)
        .set({ usedAt: sql`now()` })
        .where(
          and(
            eq(passwordResetTokens.tokenHash, sha256Hex(input.token)),
            isNull(passwordResetTokens.usedAt),
            gt(passwordResetTokens.expiresAt, sql`now()`),
          ),
        )
        .returning({ userId: passwordResetTokens.userId });
      if (!t) throw new BadRequestException(RESET_INVALID);
      const [u] = await tx
        .update(users)
        .set({ passwordHash })
        .where(and(eq(users.id, t.userId), eq(users.isActive, true)))
        .returning({ id: users.id, email: users.email });
      if (!u) throw new BadRequestException(RESET_INVALID);
      await tx
        .update(refreshTokens)
        .set({ revokedAt: sql`now()` })
        .where(and(eq(refreshTokens.userId, u.id), isNull(refreshTokens.revokedAt)));
      await this.audit.record({ action: AuditAction.passwordReset, userId: u.id, ...info });
      return u.email;
    });
    void this.mail.send(passwordChangedEmail(email));
  }

  /** currentRefreshToken: одоогийн сессийн cookie (хүчингүй болгохгүй) */
  async change(
    userId: string,
    input: ChangePasswordInput,
    currentRefreshToken: string | undefined,
    info: RequestInfo,
  ): Promise<void> {
    const [row] = await this.dbs.db
      .select({ email: users.email, passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    const ok = row ? await verify(row.passwordHash, input.currentPassword).catch(() => false) : false;
    if (!row || !ok) throw new BadRequestException(WRONG_CURRENT);
    await this.dbs.db
      .update(users)
      .set({ passwordHash: await hash(input.newPassword) })
      .where(eq(users.id, userId));
    await this.refreshTokens.revokeAllForUser(userId, currentRefreshToken);
    await this.audit.record({ action: AuditAction.passwordChanged, userId, ...info });
    void this.mail.send(passwordChangedEmail(row.email));
  }
}
