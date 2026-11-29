import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { AuthUser } from './tenant';

interface AccessTokenPayload {
  sub: string;
  email: string;
}

/** Access JWT үүсгэх / шалгах. Payload: { sub: userId, email }. */
@Injectable()
export class TokenService {
  constructor(private readonly jwt: JwtService) {}

  signAccess(user: AuthUser): Promise<string> {
    const payload: AccessTokenPayload = { sub: user.id, email: user.email };
    return this.jwt.signAsync(payload);
  }

  async verifyAccess(token: string): Promise<AuthUser> {
    let payload: Partial<AccessTokenPayload>;
    try {
      payload = await this.jwt.verifyAsync<AccessTokenPayload>(token);
    } catch {
      throw new UnauthorizedException('Нэвтрэлтийн хугацаа дууссан эсвэл токен хүчингүй байна');
    }
    if (typeof payload.sub !== 'string' || typeof payload.email !== 'string') {
      throw new UnauthorizedException('Нэвтрэлтийн хугацаа дууссан эсвэл токен хүчингүй байна');
    }
    return { id: payload.sub, email: payload.email };
  }
}
