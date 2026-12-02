import { z } from 'zod';
import { uuid } from './common';
import { CompanyRole, CompanySummary } from './company';

/**
 * Компанийн гишүүд ба урилга. Эзэмшигч: platform (members).
 *
 * Компанийн хүрээнд (X-Company-Id шаардлагатай):
 *   GET    /api/members                       -> MembersOverview          (owner, chief_accountant)
 *   POST   /api/members/invitations           body: CreateInvitationInput -> CreatedInvitation (owner)
 *          409: аль хэдийн гишүүн / хүчинтэй урилга байгаа / багцын хэрэглэгчийн хязгаар хүрсэн
 *   DELETE /api/members/invitations/:id       -> 204 (owner; урилга цуцлах)
 *   PATCH  /api/members/:userId               body: UpdateMemberInput -> MemberDto (owner)
 *          409: сүүлийн эзэмшигчийн эрхийг бууруулах
 *   DELETE /api/members/:userId               -> 204 (owner; эсвэл гишүүн өөрөө гарах)
 *          409: сүүлийн эзэмшигчийг хасах
 *
 * Урилга хүлээн авах (X-Company-Id шаардлагагүй, зөвхөн нэвтэрсэн):
 *   GET    /api/invitations/:token            -> InvitationPreview
 *   POST   /api/invitations/:token/accept     -> CompanySummary
 *          403: нэвтэрсэн хэрэглэгчийн имэйл урилгын имэйлтэй таарахгүй
 *          404: token буруу; 410: хугацаа дууссан / цуцлагдсан / ашиглагдсан
 *
 * Урилгын token нь нэг удаа л (CreatedInvitation-д) харагдана; DB-д зөвхөн sha256 hash хадгална.
 * Хүчинтэй хугацаа: INVITATION_TTL_DAYS. Имэйл илгээхгүй — эзэмшигч линкийг өөрөө дамжуулна:
 *   `${window.location.origin}/invite/${token}`
 * Хэрэглэгчийн хязгаар (seat): гишүүд + хүчинтэй урилга <= багцын maxUsers (null = хязгааргүй,
 * захиалгагүй компани = хязгааргүй).
 */
export const INVITATION_TTL_DAYS = 7;

export const MemberDto = z.object({
  userId: uuid,
  email: z.string(),
  fullName: z.string(),
  role: CompanyRole,
  /** ISO datetime */
  joinedAt: z.string(),
});
export type MemberDto = z.infer<typeof MemberDto>;

export const InvitationDto = z.object({
  id: uuid,
  email: z.string(),
  role: CompanyRole,
  invitedByName: z.string(),
  /** ISO datetime */
  createdAt: z.string(),
  /** ISO datetime */
  expiresAt: z.string(),
});
export type InvitationDto = z.infer<typeof InvitationDto>;

export const MembersOverview = z.object({
  members: z.array(MemberDto),
  /** Зөвхөн хүчинтэй (хүлээгдэж буй, хугацаа дуусаагүй) урилгууд */
  invitations: z.array(InvitationDto),
  /** Багцын хэрэглэгчийн хязгаар; null = хязгааргүй */
  seatLimit: z.number().int().nullable(),
  /** гишүүд + хүчинтэй урилга */
  seatsUsed: z.number().int(),
});
export type MembersOverview = z.infer<typeof MembersOverview>;

export const CreateInvitationInput = z.object({
  email: z.string().email(),
  role: CompanyRole,
});
export type CreateInvitationInput = z.infer<typeof CreateInvitationInput>;

export const CreatedInvitation = z.object({
  invitation: InvitationDto,
  /** Нэг удаа л харагдана */
  token: z.string(),
  /** Урилгын линкийг уригдсан имэйл рүү илгээсэн эсэх (имэйл тохируулаагүй/алдаа → false; линкийг гараар дамжуулна) */
  emailSent: z.boolean(),
});
export type CreatedInvitation = z.infer<typeof CreatedInvitation>;

export const UpdateMemberInput = z.object({ role: CompanyRole });
export type UpdateMemberInput = z.infer<typeof UpdateMemberInput>;

export const InvitationPreview = z.object({
  companyName: z.string(),
  email: z.string(),
  role: CompanyRole,
  invitedByName: z.string(),
  /** ISO datetime */
  expiresAt: z.string(),
  /** Нэвтэрсэн хэрэглэгчийн имэйл урилгын имэйлтэй таарч байгаа эсэх */
  emailMatches: z.boolean(),
});
export type InvitationPreview = z.infer<typeof InvitationPreview>;

/** POST /api/invitations/:token/accept -ийн хариу */
export const AcceptInvitationResponse = CompanySummary;
export type AcceptInvitationResponse = CompanySummary;
