import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { hash, verify } from '@node-rs/argon2';
import { eq } from 'drizzle-orm';
import type { AuthResponse, LoginInput, MeResponse, RegisterInput, UserDto } from '@sanhuu/shared';
import { DbService } from '../../db/db.service';
import { users } from '../../db/schema/platform';
import { MembershipService } from '../companies/membership.service';
import { RefreshTokenService, REFRESH_INVALID, type IssuedRefreshToken } from './refresh-token.service';
import { TokenService } from './token.service';

export interface AuthResult {
  response: AuthResponse;
  refresh: IssuedRefreshToken;
}

const INVALID_CREDENTIALS = 'Имэйл эсвэл нууц үг буруу байна';
const EMAIL_TAKEN = 'Энэ имэйл хаягаар бүртгэл аль хэдийн үүссэн байна';

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } } | null;
  return e?.code === '23505' || e?.cause?.code === '23505';
}

@Injectable()
export class AuthService {
  /** Хэрэглэгч олдоогүй үед ч argon2 verify ажиллуулж хугацааны ялгаагаар имэйл таахаас сэргийлнэ */
  private dummyHash?: Promise<string>;

  constructor(
    private readonly dbs: DbService,
    private readonly tokens: TokenService,
    private readonly refreshTokens: RefreshTokenService,
    private readonly membership: MembershipService,
  ) {}

  async register(input: RegisterInput): Promise<AuthResult> {
    const email = normalizeEmail(input.email);
    const passwordHash = await hash(input.password);
    let user: UserDto;
    try {
      [user] = await this.dbs.db
        .insert(users)
        .values({ email, passwordHash, fullName: input.fullName.trim() })
        .returning({ id: users.id, email: users.email, fullName: users.fullName });
    } catch (err) {
      if (isUniqueViolation(err)) throw new ConflictException(EMAIL_TAKEN);
      throw err;
    }
    return this.issue(user);
  }

  async login(input: LoginInput): Promise<AuthResult> {
    const email = normalizeEmail(input.email);
    const [row] = await this.dbs.db.select().from(users).where(eq(users.email, email)).limit(1);
    if (!row) {
      await verify(await this.getDummyHash(), input.password).catch(() => false);
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }
    const ok = await verify(row.passwordHash, input.password).catch(() => false);
    if (!ok || !row.isActive) throw new UnauthorizedException(INVALID_CREDENTIALS);
    return this.issue({ id: row.id, email: row.email, fullName: row.fullName });
  }

  async refresh(token: string | undefined): Promise<AuthResult> {
    if (!token) throw new UnauthorizedException(REFRESH_INVALID);
    const rotated = await this.refreshTokens.rotate(token);
    const user = await this.findActiveUser(rotated.userId);
    if (!user) {
      await this.refreshTokens.revokeAllForUser(rotated.userId);
      throw new UnauthorizedException(REFRESH_INVALID);
    }
    const accessToken = await this.tokens.signAccess(user);
    return { response: { accessToken, user }, refresh: { token: rotated.token, expiresAt: rotated.expiresAt } };
  }

  async logout(token: string | undefined): Promise<void> {
    if (token) await this.refreshTokens.revoke(token);
  }

  async me(userId: string): Promise<MeResponse> {
    const user = await this.findActiveUser(userId);
    if (!user) throw new UnauthorizedException('Нэвтрэх шаардлагатай');
    const companies = await this.membership.listCompanies(userId);
    return { user, companies, mfaEnabled: false }; // TODO(mfa агент): бодит утга
  }

  private async issue(user: UserDto): Promise<AuthResult> {
    const [accessToken, refresh] = await Promise.all([
      this.tokens.signAccess(user),
      this.refreshTokens.issue(user.id),
    ]);
    return { response: { accessToken, user }, refresh };
  }

  private async findActiveUser(userId: string): Promise<UserDto | null> {
    const [row] = await this.dbs.db
      .select({ id: users.id, email: users.email, fullName: users.fullName, isActive: users.isActive })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!row?.isActive) return null;
    return { id: row.id, email: row.email, fullName: row.fullName };
  }

  private getDummyHash(): Promise<string> {
    this.dummyHash ??= hash('timing-equalizer-not-a-real-password');
    return this.dummyHash;
  }
}
