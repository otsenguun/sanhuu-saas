import { z } from 'zod';
import { uuid } from './common';

/**
 * POST /api/auth/register  body: RegisterInput -> AuthResponse (+ refresh cookie)
 * POST /api/auth/login     body: LoginInput    -> AuthResponse (+ refresh cookie)
 * POST /api/auth/refresh   (cookie)            -> AuthResponse (refresh token rotate хийнэ)
 * POST /api/auth/logout    (cookie)            -> 204
 * GET  /api/auth/me        (Bearer)            -> MeResponse
 * Access token: Authorization: Bearer <jwt>, 15 минут. Refresh: 30 хоног, httpOnly cookie.
 */
export const RegisterInput = z.object({
  email: z.string().email(),
  password: z.string().min(8, 'Нууц үг хамгийн багадаа 8 тэмдэгт'),
  fullName: z.string().min(2).max(120),
});
export type RegisterInput = z.infer<typeof RegisterInput>;

export const LoginInput = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});
export type LoginInput = z.infer<typeof LoginInput>;

export const UserDto = z.object({ id: uuid, email: z.string(), fullName: z.string() });
export type UserDto = z.infer<typeof UserDto>;

export const AuthResponse = z.object({ accessToken: z.string(), user: UserDto });
export type AuthResponse = z.infer<typeof AuthResponse>;
