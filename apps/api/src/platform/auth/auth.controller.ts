import { Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import {
  LoginInput,
  MfaLoginInput,
  type LoginResponse,
  REFRESH_COOKIE,
  RegisterInput,
  type AuthResponse,
  type MeResponse,
} from '@sanhuu/shared';
import type { CookieOptions, Request, Response } from 'express';
import { AuditService } from '../audit/audit.service';
import { ZodPipe } from '../../common/zod.pipe';
import { isProduction } from '../platform.config';
import { AuthService, type AuthResult } from './auth.service';
import { Authenticated, CurrentUser, type AuthUser } from './tenant';

/** Refresh cookie зөвхөн /api/auth/* руу илгээгдэнэ */
const REFRESH_COOKIE_PATH = '/api/auth';

function cookieBaseOptions(): CookieOptions {
  return { httpOnly: true, sameSite: 'lax', secure: isProduction(), path: REFRESH_COOKIE_PATH };
}

function readRefreshCookie(req: Request): string | undefined {
  const parsed = (req as Request & { cookies?: Record<string, string> }).cookies?.[REFRESH_COOKIE];
  if (parsed) return parsed;
  // cookie-parser холбогдоогүй үед (жишээ нь тест) header-ээс шууд уншина
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0 && part.slice(0, idx).trim() === REFRESH_COOKIE) {
      return decodeURIComponent(part.slice(idx + 1).trim()) || undefined;
    }
  }
  return undefined;
}

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('register')
  async register(
    @Body(new ZodPipe(RegisterInput)) body: RegisterInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    return this.respond(res, await this.auth.register(body, AuditService.requestInfo(req)));
  }

  @Post('login')
  @HttpCode(200)
  async login(
    @Body(new ZodPipe(LoginInput)) body: LoginInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<LoginResponse> {
    const result = await this.auth.login(body, AuditService.requestInfo(req));
    if ('mfaRequired' in result) return result; // cookie тавихгүй
    return this.respond(res, result);
  }

  @Post('login/mfa')
  @HttpCode(200)
  async loginMfa(
    @Body(new ZodPipe(MfaLoginInput)) body: MfaLoginInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    return this.respond(res, await this.auth.loginMfa(body, AuditService.requestInfo(req)));
  }

  @Post('refresh')
  @HttpCode(200)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<AuthResponse> {
    try {
      return this.respond(res, await this.auth.refresh(readRefreshCookie(req)));
    } catch (err) {
      res.clearCookie(REFRESH_COOKIE, cookieBaseOptions());
      throw err;
    }
  }

  @Post('logout')
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.auth.logout(readRefreshCookie(req));
    res.clearCookie(REFRESH_COOKIE, cookieBaseOptions());
  }

  @Get('me')
  @Authenticated()
  me(@CurrentUser() user: AuthUser): Promise<MeResponse> {
    return this.auth.me(user.id);
  }

  private respond(res: Response, result: AuthResult): AuthResponse {
    res.cookie(REFRESH_COOKIE, result.refresh.token, {
      ...cookieBaseOptions(),
      expires: result.refresh.expiresAt,
    });
    return result.response;
  }
}
