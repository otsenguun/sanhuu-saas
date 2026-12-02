import { describe, expect, it } from 'vitest';
import { ChangePasswordForm, extractResetToken, ResetPasswordForm } from './password';

describe('extractResetToken', () => {
  it('reads token', () => {
    expect(extractResetToken('?token=abc.def')).toBe('abc.def');
    expect(extractResetToken('token=x%20y')).toBe('x y');
  });
  it('returns null when missing/empty', () => {
    expect(extractResetToken('')).toBeNull();
    expect(extractResetToken('?token=')).toBeNull();
    expect(extractResetToken('?token=%20')).toBeNull();
    expect(extractResetToken('?other=1')).toBeNull();
  });
});

describe('password forms', () => {
  it('reset: min 8 and match', () => {
    expect(ResetPasswordForm.safeParse({ password: 'short', confirmPassword: 'short' }).success).toBe(false);
    const r = ResetPasswordForm.safeParse({ password: 'longenough', confirmPassword: 'different1' });
    expect(r.success).toBe(false);
    expect(!r.success && r.error.issues[0].path).toEqual(['confirmPassword']);
    expect(ResetPasswordForm.safeParse({ password: 'longenough', confirmPassword: 'longenough' }).success).toBe(true);
  });
  it('change: requires current, min 8, match', () => {
    expect(ChangePasswordForm.safeParse({ currentPassword: '', newPassword: 'longenough', confirmPassword: 'longenough' }).success).toBe(false);
    expect(ChangePasswordForm.safeParse({ currentPassword: 'old', newPassword: 'longenough', confirmPassword: 'nope' }).success).toBe(false);
    expect(ChangePasswordForm.safeParse({ currentPassword: 'old', newPassword: 'longenough', confirmPassword: 'longenough' }).success).toBe(true);
  });
});
