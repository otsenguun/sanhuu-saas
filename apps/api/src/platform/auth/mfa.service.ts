import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { verify } from '@node-rs/argon2';
import { and, eq, isNull, sql } from 'drizzle-orm';
import {
  AuditAction,
  MFA_LOCK_MINUTES,
  MFA_MAX_FAILED_ATTEMPTS,
  MFA_TOKEN_TTL_SECONDS,
  type MfaDisableInput,
  type MfaRecoveryCodes,
  type MfaSetup,
  type MfaStatus,
} from '@sanhuu/shared';
import { DbService } from '../../db/db.service';
import { mfaRecoveryCodes, users } from '../../db/schema/platform';
import { AuditService } from '../audit/audit.service';
import { decryptSecret, encryptSecret, mfaTokenKey } from './mfa-crypto';
import { generateRecoveryCodes, hashRecoveryCode } from './recovery-codes';
import { generateTotpSecret, matchTotpStep, otpauthUrl } from './totp';

export interface RequestInfo {
  ip: string | null;
  userAgent: string | null;
}

type UserRow = typeof users.$inferSelect;

const BAD_CODE = 'Баталгаажуулах код буруу байна';
const LOCKED = 'Олон удаа буруу код оруулсан тул түр түгжигдлээ. Дараа дахин оролдоно уу';
const BAD_MFA_TOKEN = 'Баталгаажуулах токен хүчингүй эсвэл хугацаа дууссан байна';
const BAD_PASSWORD = 'Нууц үг буруу байна';
const ALREADY_ENABLED = 'Хоёр шатлалт баталгаажуулалт аль хэдийн идэвхтэй байна';
const NOT_ENABLED = 'Хоёр шатлалт баталгаажуулалт идэвхгүй байна';

/** TOTP 2FA: setup/enable/disable, нэвтрэх үеийн код шалгалт, сэргээх код, түгжээ. */
@Injectable()
export class MfaService {
  /** Тест дээр цагийг тохируулах боломжтой */
  now: () => number = () => Date.now();

  constructor(
    private readonly dbs: DbService,
    private readonly jwt: JwtService,
    private readonly audit: AuditService,
  ) {}

  // --- mfaToken (access token-оос ӨӨР түлхүүр) ---

  signMfaToken(userId: string): Promise<string> {
    return this.jwt.signAsync(
      { sub: userId, typ: 'mfa' },
      { secret: mfaTokenKey(), expiresIn: MFA_TOKEN_TTL_SECONDS, algorithm: 'HS256' },
    );
  }

  async readMfaToken(token: string): Promise<string> {
    try {
      const p = await this.jwt.verifyAsync<{ sub?: unknown; typ?: unknown }>(token, {
        secret: mfaTokenKey(),
        algorithms: ['HS256'],
      });
      if (p.typ === 'mfa' && typeof p.sub === 'string') return p.sub;
    } catch {
      /* доор throw */
    }
    throw new UnauthorizedException(BAD_MFA_TOKEN);
  }

  // --- Нэвтрэх үеийн шалгалт ---

  /** /login/mfa: код (TOTP эсвэл сэргээх) шалгана. Амжилттай бол хэрэглэгчийн мөрийг буцаана. */
  async verifyLogin(userId: string, code: string, info: RequestInfo): Promise<UserRow> {
    const row = await this.getUser(userId);
    if (!row || !row.isActive || !row.totpEnabledAt || !row.totpSecretEnc) {
      throw new UnauthorizedException(BAD_MFA_TOKEN);
    }
    await this.checkCode(row, code, info, { fail: () => new UnauthorizedException(BAD_CODE) });
    return row;
  }

  // --- Тохиргоо ---

  async status(userId: string): Promise<MfaStatus> {
    const row = await this.requireUser(userId);
    const [r] = await this.dbs.db
      .select({ n: sql<number>`count(*)::int` })
      .from(mfaRecoveryCodes)
      .where(and(eq(mfaRecoveryCodes.userId, userId), isNull(mfaRecoveryCodes.usedAt)));
    return {
      enabled: row.totpEnabledAt !== null,
      enabledAt: row.totpEnabledAt?.toISOString() ?? null,
      recoveryCodesRemaining: row.totpEnabledAt ? (r?.n ?? 0) : 0,
    };
  }

  async setup(userId: string): Promise<MfaSetup> {
    const row = await this.requireUser(userId);
    const secret = generateTotpSecret();
    const updated = await this.dbs.db
      .update(users)
      .set({ totpSecretEnc: encryptSecret(secret), totpLastStep: null })
      .where(and(eq(users.id, userId), isNull(users.totpEnabledAt)))
      .returning({ id: users.id });
    if (updated.length === 0) throw new ConflictException(ALREADY_ENABLED);
    return { secret, otpauthUrl: otpauthUrl(row.email, secret) };
  }

  async enable(userId: string, code: string, info: RequestInfo): Promise<MfaRecoveryCodes> {
    const row = await this.requireUser(userId);
    if (row.totpEnabledAt) throw new ConflictException(ALREADY_ENABLED);
    if (!row.totpSecretEnc) throw new BadRequestException('Эхлээд 2FA-г тохируулна уу (setup)');
    await this.checkCode(row, code, info, {
      totpOnly: true,
      extraSet: { totpEnabledAt: new Date(this.now()) },
      fail: () => new BadRequestException(BAD_CODE),
    });
    const codes = await this.replaceRecoveryCodes(userId);
    await this.audit.record({ action: AuditAction.mfaEnabled, userId, ...info });
    return { recoveryCodes: codes };
  }

  async disable(userId: string, input: MfaDisableInput, info: RequestInfo): Promise<void> {
    const row = await this.requireUser(userId);
    if (!row.totpEnabledAt) throw new BadRequestException(NOT_ENABLED);
    if (!(await verify(row.passwordHash, input.password).catch(() => false))) {
      throw new BadRequestException(BAD_PASSWORD);
    }
    await this.checkCode(row, input.code, info, { fail: () => new BadRequestException(BAD_CODE) });
    await this.dbs.db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({ totpSecretEnc: null, totpEnabledAt: null, totpLastStep: null, mfaFailedCount: 0, mfaLockedUntil: null })
        .where(eq(users.id, userId));
      await tx.delete(mfaRecoveryCodes).where(eq(mfaRecoveryCodes.userId, userId));
    });
    await this.audit.record({ action: AuditAction.mfaDisabled, userId, ...info });
  }

  async regenerateRecoveryCodes(userId: string, code: string, info: RequestInfo): Promise<MfaRecoveryCodes> {
    const row = await this.requireUser(userId);
    if (!row.totpEnabledAt) throw new BadRequestException(NOT_ENABLED);
    await this.checkCode(row, code, info, { totpOnly: true, fail: () => new BadRequestException(BAD_CODE) });
    const codes = await this.replaceRecoveryCodes(userId);
    await this.audit.record({ action: AuditAction.mfaRecoveryCodesRegenerated, userId, ...info });
    return { recoveryCodes: codes };
  }

  // --- Дотоод ---

  private async getUser(userId: string): Promise<UserRow | undefined> {
    const [row] = await this.dbs.db.select().from(users).where(eq(users.id, userId)).limit(1);
    return row;
  }

  private async requireUser(userId: string): Promise<UserRow> {
    const row = await this.getUser(userId);
    if (!row || !row.isActive) throw new UnauthorizedException('Нэвтрэх шаардлагатай');
    return row;
  }

  private async replaceRecoveryCodes(userId: string): Promise<string[]> {
    const codes = generateRecoveryCodes();
    await this.dbs.db.transaction(async (tx) => {
      await tx.delete(mfaRecoveryCodes).where(eq(mfaRecoveryCodes.userId, userId));
      await tx.insert(mfaRecoveryCodes).values(codes.map((c) => ({ userId, codeHash: hashRecoveryCode(c) })));
    });
    return codes;
  }

  /**
   * Код шалгана: түгжигдсэн бол 429 (кодыг шалгахгүй). Яг 6 оронтой тоо бол TOTP, үгүй бол сэргээх код.
   * Буруу бол атомаар тоолуур нэмж, audit бичээд opts.fail()-ийн алдааг шиднэ.
   */
  private async checkCode(
    row: UserRow,
    code: string,
    info: RequestInfo,
    opts: { totpOnly?: boolean; extraSet?: Partial<typeof users.$inferInsert>; fail: () => HttpException },
  ): Promise<void> {
    if (row.mfaLockedUntil && row.mfaLockedUntil.getTime() > Date.now()) {
      throw new HttpException(LOCKED, HttpStatus.TOO_MANY_REQUESTS);
    }
    if (await this.matchCode(row, code, info, opts)) {
      if (row.mfaFailedCount > 0 || row.mfaLockedUntil) {
        await this.dbs.db
          .update(users)
          .set({ mfaFailedCount: 0, mfaLockedUntil: null })
          .where(eq(users.id, row.id));
      }
      return;
    }
    const lockUntil = new Date(Date.now() + MFA_LOCK_MINUTES * 60_000).toISOString();
    const next = sql`${users.mfaFailedCount} + 1`;
    await this.dbs.db
      .update(users)
      .set({
        mfaFailedCount: sql`case when ${next} >= ${MFA_MAX_FAILED_ATTEMPTS} then 0 else ${next} end`,
        mfaLockedUntil: sql`case when ${next} >= ${MFA_MAX_FAILED_ATTEMPTS} then ${lockUntil}::timestamptz else ${users.mfaLockedUntil} end`,
      })
      .where(eq(users.id, row.id));
    await this.audit.record({ action: AuditAction.mfaChallengeFailed, userId: row.id, ...info });
    throw opts.fail();
  }

  private async matchCode(
    row: UserRow,
    code: string,
    info: RequestInfo,
    opts: { totpOnly?: boolean; extraSet?: Partial<typeof users.$inferInsert> },
  ): Promise<boolean> {
    const trimmed = code.trim();
    if (/^\d{6}$/.test(trimmed)) {
      if (!row.totpSecretEnc) return false;
      const step = matchTotpStep(decryptSecret(row.totpSecretEnc), trimmed, this.now(), row.totpLastStep);
      if (step === null) return false;
      // Replay: зөвхөн илүү шинэ алхмыг атомаар хүлээн авна
      const upd = await this.dbs.db
        .update(users)
        .set({ ...opts.extraSet, totpLastStep: step })
        .where(and(eq(users.id, row.id), sql`(${users.totpLastStep} is null or ${users.totpLastStep} < ${step})`))
        .returning({ id: users.id });
      return upd.length > 0;
    }
    if (opts.totpOnly) return false;
    const used = await this.dbs.db
      .update(mfaRecoveryCodes)
      .set({ usedAt: new Date() })
      .where(
        and(
          eq(mfaRecoveryCodes.userId, row.id),
          eq(mfaRecoveryCodes.codeHash, hashRecoveryCode(trimmed)),
          isNull(mfaRecoveryCodes.usedAt),
        ),
      )
      .returning({ id: mfaRecoveryCodes.id });
    if (used.length === 0) return false;
    await this.audit.record({ action: AuditAction.mfaRecoveryCodeUsed, userId: row.id, ...info });
    return true;
  }
}
