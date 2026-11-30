import { describe, expect, it } from 'vitest';
import { inviteLink, invitePath, safeReturnTo } from './invite';
import { initialLoginStep, isPlausibleMfaCode, loginStepReducer } from './login-mfa';

describe('invite helpers', () => {
  it('builds the invite link', () => {
    expect(inviteLink('abc123', 'https://app.sanhuu.mn')).toBe('https://app.sanhuu.mn/invite/abc123');
    expect(invitePath('a/b')).toBe('/invite/a%2Fb');
  });
  it('safeReturnTo only allows in-app paths', () => {
    expect(safeReturnTo('/invite/abc')).toBe('/invite/abc');
    expect(safeReturnTo('/journal?page=2')).toBe('/journal?page=2');
    expect(safeReturnTo('https://evil.com')).toBe('/');
    expect(safeReturnTo('//evil.com')).toBe('/');
    expect(safeReturnTo('/login')).toBe('/');
    expect(safeReturnTo('/register?x=1')).toBe('/');
    expect(safeReturnTo(undefined)).toBe('/');
  });
});

describe('login MFA step', () => {
  it('moves to mfa on challenge, toggles recovery, goes back', () => {
    let s = loginStepReducer(initialLoginStep, { type: 'challenge', mfaToken: 't' });
    expect(s).toEqual({ step: 'mfa', mfaToken: 't', useRecovery: false });
    s = loginStepReducer(s, { type: 'toggleRecovery' });
    expect(s).toMatchObject({ useRecovery: true });
    expect(loginStepReducer(s, { type: 'back' })).toEqual({ step: 'password' });
    expect(loginStepReducer(initialLoginStep, { type: 'toggleRecovery' })).toEqual(initialLoginStep);
  });
  it('validates code length', () => {
    expect(isPlausibleMfaCode('123456')).toBe(true);
    expect(isPlausibleMfaCode(' 12345 ')).toBe(false);
    expect(isPlausibleMfaCode('abcde-12345')).toBe(true);
  });
});
