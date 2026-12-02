import { beforeEach, describe, expect, it } from 'vitest';
import { isMfaChallenge } from '@sanhuu/shared';
import { createMockApi } from './mock-api';
import { checkMfaCode, seatLimitReached } from './iam-logic';
import { DEMO_USER } from './seed';
import { companyStore, tokenStore } from '../session';
import { ApiRequestError } from '../errors';

const status = async (p: Promise<unknown>) => {
  const e = await p.then(
    () => null,
    (x: unknown) => x,
  );
  expect(e).toBeInstanceOf(ApiRequestError);
  return (e as ApiRequestError).status;
};

async function setup() {
  tokenStore.set(null);
  companyStore.set(null);
  const api = createMockApi({ latency: [0, 0], persist: false });
  await api.login({ email: DEMO_USER.email, password: DEMO_USER.password });
  const demo = (await api.listCompanies()).find((c) => c.role === 'owner')!;
  companyStore.set(demo.id);
  return { api, demo };
}

describe('iam-logic', () => {
  it('accepts TOTP-shaped codes and consumes recovery codes once', () => {
    expect(checkMfaCode('123456', []).ok).toBe(true);
    const r = checkMfaCode('ABCDE-12345', ['abcde-12345', 'zzzzz-99999']);
    expect(r).toMatchObject({ ok: true, recoveryUsed: true, remaining: ['zzzzz-99999'] });
    expect(checkMfaCode('nope-nope1', ['abcde-12345']).ok).toBe(false);
  });
  it('seat limit', () => {
    expect(seatLimitReached(5, 5)).toBe(true);
    expect(seatLimitReached(4, 5)).toBe(false);
    expect(seatLimitReached(99, null)).toBe(false);
  });
});

describe('mock MFA login', () => {
  it('requires a second step once enabled', async () => {
    const { api } = await setup();
    await api.setupMfa();
    const { recoveryCodes } = await api.enableMfa({ code: '123456' });
    expect(recoveryCodes).toHaveLength(10);
    expect((await api.getMfaStatus()).enabled).toBe(true);
    await api.logout();

    const res = await api.login({ email: DEMO_USER.email, password: DEMO_USER.password });
    expect(isMfaChallenge(res)).toBe(true);
    if (!isMfaChallenge(res)) return;
    expect(await status(api.loginMfa({ mfaToken: res.mfaToken, code: 'wrong-code1' }))).toBe(401);
    const ok = await api.loginMfa({ mfaToken: res.mfaToken, code: recoveryCodes[0]! });
    expect(ok.user.email).toBe(DEMO_USER.email);
    expect((await api.getMfaStatus()).recoveryCodesRemaining).toBe(9);
    expect((await api.me()).mfaEnabled).toBe(true);
  });
});

describe('mock members & invitations', () => {
  beforeEach(() => tokenStore.set(null));

  it('invite -> preview -> accept by another user, with 409/403/410 cases', async () => {
    const { api, demo } = await setup();
    const created = await api.createInvitation({ email: 'new@x.mn', role: 'viewer' });
    expect(created.token.length).toBeGreaterThan(20);
    expect(await status(api.createInvitation({ email: 'NEW@x.mn', role: 'viewer' }))).toBe(409);
    expect(await status(api.createInvitation({ email: DEMO_USER.email, role: 'viewer' }))).toBe(409);
    let ov = await api.listMembers();
    expect(ov.invitations).toHaveLength(1);
    expect(ov.seatsUsed).toBe(ov.members.length + 1);

    // Өөр хэрэглэгч (имэйл таарахгүй)
    await api.logout();
    await api.register({ email: 'other@x.mn', password: 'password1', fullName: 'Other' });
    expect((await api.getInvitationPreview(created.token)).emailMatches).toBe(false);
    expect(await status(api.acceptInvitation(created.token))).toBe(403);
    expect(await status(api.getInvitationPreview('nope'))).toBe(404);

    await api.logout();
    await api.register({ email: 'new@x.mn', password: 'password1', fullName: 'New' });
    const p = await api.getInvitationPreview(created.token);
    expect(p).toMatchObject({ emailMatches: true, role: 'viewer' });
    const company = await api.acceptInvitation(created.token);
    expect(company.id).toBe(demo.id);
    expect(await status(api.getInvitationPreview(created.token))).toBe(410);

    await api.logout();
    await api.login({ email: DEMO_USER.email, password: DEMO_USER.password });
    ov = await api.listMembers();
    expect(ov.invitations).toHaveLength(0);
    expect(ov.members.some((m) => m.email === 'new@x.mn' && m.role === 'viewer')).toBe(true);
    const audit = await api.listAuditLog({ page: 1, pageSize: 50 });
    expect(audit.items.some((e) => e.action === 'members.invitation_accepted')).toBe(true);
  });

  it('protects the last owner and lets owner change roles', async () => {
    const { api } = await setup();
    const ov = await api.listMembers();
    const me = ov.members[0]!;
    expect(await status(api.updateMemberRole(me.userId, 'viewer'))).toBe(409);
    expect(await status(api.removeMember(me.userId))).toBe(409);
    const inv = await api.createInvitation({ email: 'rev@x.mn', role: 'cashier' });
    await api.revokeInvitation(inv.invitation.id);
    expect((await api.listMembers()).invitations).toHaveLength(0);
  });
});

describe('mock password flows', () => {
  const origInfo = console.info;
  const grabToken = async (api: ReturnType<typeof createMockApi>, email: string) => {
    let msg = '';
    console.info = (m: string) => {
      msg = String(m);
    };
    await api.forgotPassword({ email });
    console.info = origInfo;
    return /token=(.+)$/.exec(msg)?.[1];
  };

  it('forgot is neutral for unknown emails; reset is single use', async () => {
    tokenStore.set(null);
    const api = createMockApi({ latency: [0, 0], persist: false });
    expect(await grabToken(api, 'nobody@example.com')).toBeUndefined();
    const token = await grabToken(api, DEMO_USER.email);
    expect(token).toBeTruthy();
    await api.resetPassword({ token: token!, password: 'brandnew123' });
    expect(await status(api.resetPassword({ token: token!, password: 'another123' }))).toBe(400);
    expect(await status(api.login({ email: DEMO_USER.email, password: DEMO_USER.password }))).toBe(401);
    await api.login({ email: DEMO_USER.email, password: 'brandnew123' });
  });

  it('reset rejects expired and superseded tokens', async () => {
    tokenStore.set(null);
    let now = new Date('2026-01-01T00:00:00Z');
    const api = createMockApi({ latency: [0, 0], persist: false, now: () => now });
    const t1 = await grabToken(api, DEMO_USER.email);
    const t2 = await grabToken(api, DEMO_USER.email);
    expect(await status(api.resetPassword({ token: t1!, password: 'brandnew123' }))).toBe(400);
    now = new Date(now.getTime() + 61 * 60_000);
    expect(await status(api.resetPassword({ token: t2!, password: 'brandnew123' }))).toBe(400);
  });

  it('change checks current password', async () => {
    const { api } = await setup();
    expect(await status(api.changePassword({ currentPassword: 'wrong-one', newPassword: 'brandnew123' }))).toBe(400);
    await api.changePassword({ currentPassword: DEMO_USER.password, newPassword: 'brandnew123' });
    await api.logout();
    await api.login({ email: DEMO_USER.email, password: 'brandnew123' });
  });
});
