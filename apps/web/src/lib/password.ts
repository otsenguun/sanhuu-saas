import { z } from 'zod';
import { ChangePasswordInput, ResetPasswordInput } from '@sanhuu/shared';

const mismatch = { message: 'Нууц үг таарахгүй байна', path: ['confirmPassword'] };

export const ResetPasswordForm = z
  .object({ password: ResetPasswordInput.shape.password, confirmPassword: z.string() })
  .refine((v) => v.password === v.confirmPassword, mismatch);
export type ResetPasswordForm = z.infer<typeof ResetPasswordForm>;

export const ChangePasswordForm = z
  .object({
    currentPassword: ChangePasswordInput.shape.currentPassword,
    newPassword: ChangePasswordInput.shape.newPassword,
    confirmPassword: z.string(),
  })
  .refine((v) => v.newPassword === v.confirmPassword, mismatch);
export type ChangePasswordForm = z.infer<typeof ChangePasswordForm>;

/** `?token=...` -> token (хоосон/байхгүй бол null). Токеныг лог хийхгүй. */
export function extractResetToken(search: string): string | null {
  const t = new URLSearchParams(search).get('token')?.trim();
  return t ? t : null;
}
