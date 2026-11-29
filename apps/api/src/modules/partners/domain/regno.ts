import { ORG_REGNO_REGEX, PERSON_REGNO_REGEX, type PartnerType } from '@sanhuu/shared';

/** Гэрээний (CreatePartnerInput/UpdatePartnerInput) мессежтэй ижил */
export const INVALID_REGNO_MESSAGE = 'Регистрийн дугаар буруу (байгууллага: 7 оронтой, хувь хүн: УБ12345678)';

/** Харилцагчийн код: "Х-00001" (компани тус бүрт завсаргүй) */
export const PARTNER_CODE_PREFIX = 'Х';

export function formatPartnerCode(seq: number): string {
  if (!Number.isInteger(seq) || seq < 1) throw new Error(`Invalid partner sequence: ${seq}`);
  return `${PARTNER_CODE_PREFIX}-${String(seq).padStart(5, '0')}`;
}

/** Регистрийн дугаарыг жигдлэнэ: trim + том үсэг; хоосон бол null */
export function normalizeRegNo(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const v = value.trim().toUpperCase();
  return v === '' ? null : v;
}

/** Төрөлд тохирох регистр эсэх (null — регистргүй харилцагч, зөвшөөрнө) */
export function isValidRegNo(type: PartnerType, regNo: string | null): boolean {
  if (regNo === null) return true;
  return (type === 'organization' ? ORG_REGNO_REGEX : PERSON_REGNO_REGEX).test(regNo);
}

/** Регистрийн хэлбэрээс төрлийг тодорхойлно (аль нь ч биш бол null) */
export function detectPartnerType(regNo: string): PartnerType | null {
  if (ORG_REGNO_REGEX.test(regNo)) return 'organization';
  if (PERSON_REGNO_REGEX.test(regNo)) return 'individual';
  return null;
}
