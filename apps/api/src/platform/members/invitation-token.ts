import { createHash, randomBytes } from 'node:crypto';

/** Урилгын token: 32 byte санамсаргүй, base64url. DB-д зөвхөн sha256 hex хадгална. */
export function generateInvitationToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashInvitationToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Багцын хязгаарт шинэ суудал багтах эсэх (null = хязгааргүй) */
export function seatAvailable(seatsUsed: number, seatLimit: number | null): boolean {
  return seatLimit === null || seatsUsed < seatLimit;
}
