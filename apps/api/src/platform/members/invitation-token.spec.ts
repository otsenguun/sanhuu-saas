import { generateInvitationToken, hashInvitationToken, seatAvailable } from './invitation-token';

describe('invitation token', () => {
  it('base64url, 43 тэмдэгт, давхцахгүй', () => {
    const a = generateInvitationToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(generateInvitationToken()).not.toBe(a);
  });
  it('sha256 hex', () => {
    expect(hashInvitationToken('x')).toMatch(/^[0-9a-f]{64}$/);
    expect(hashInvitationToken('x')).toBe(hashInvitationToken('x'));
  });
  it('seatAvailable', () => {
    expect(seatAvailable(5, null)).toBe(true);
    expect(seatAvailable(1, 2)).toBe(true);
    expect(seatAvailable(2, 2)).toBe(false);
  });
});
