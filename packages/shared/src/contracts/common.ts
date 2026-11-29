import { z } from 'zod';
import { MONEY_REGEX } from '../money';

export const uuid = z.string().uuid();
/** YYYY-MM-DD */
export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Огноо YYYY-MM-DD форматтай байна');
export const moneyString = z.string().regex(MONEY_REGEX, 'Мөнгөн дүн буруу');

/** Бүх tenant-тэй request энэ header-ийг илгээнэ */
export const COMPANY_HEADER = 'X-Company-Id';
/** Refresh token хадгалах httpOnly cookie */
export const REFRESH_COOKIE = 'sanhuu_rt';

export const ApiError = z.object({
  statusCode: z.number(),
  message: z.union([z.string(), z.array(z.string())]),
  error: z.string().optional(),
});
export type ApiError = z.infer<typeof ApiError>;
