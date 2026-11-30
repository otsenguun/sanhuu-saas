import { INVITATION_TTL_DAYS } from '@sanhuu/shared';

/** Урилгын линк: `${origin}/invite/${token}` */
export const inviteLink = (token: string, origin: string): string => `${origin}/invite/${encodeURIComponent(token)}`;

export const invitePath = (token: string): string => `/invite/${encodeURIComponent(token)}`;

export const inviteExpiryNote = `Энэ линк зөвхөн одоо харагдана. ${INVITATION_TTL_DAYS} хоногийн дараа хүчингүй болно.`;

/**
 * Нэвтэрсний дараа буцах зам. Зөвхөн апп доторх зам (`/...`, `//` биш), login/register биш.
 * Эс бөгөөс '/'.
 */
export function safeReturnTo(from: unknown): string {
  if (typeof from !== 'string' || !from.startsWith('/') || from.startsWith('//') || from.includes('\\')) return '/';
  if (/^\/(login|register)(\/|\?|$)/.test(from)) return '/';
  return from;
}

/** login/register хуудас руу явахдаа "буцах зам"-ыг дамжуулах router state */
export const returnToState = (path: string): { from: string } => ({ from: path });
