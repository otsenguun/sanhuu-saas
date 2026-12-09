import { z } from 'zod';
import { uuid } from './common';
import { UserDto } from './auth';

/**
 * GET  /api/companies        -> CompanySummary[]  (миний гишүүн компаниуд)
 * POST /api/companies        body: CreateCompanyInput -> CompanySummary
 *      Компани үүсэхэд 'company.created' event гарч, ledger модуль дансны төлөвлөгөө,
 *      тайлант үеийг автоматаар үүсгэнэ. Үүсгэсэн хүн 'owner' эрхтэй болно.
 * GET  /api/companies/:id    -> CompanySummary (X-Company-Id шаардлагагүй, гишүүн байх ёстой)
 */
export const CompanyRole = z.enum(['owner', 'chief_accountant', 'accountant', 'cashier', 'viewer']);
export type CompanyRole = z.infer<typeof CompanyRole>;

export const CompanyRoleLabel: Record<CompanyRole, string> = {
  owner: 'Эзэмшигч',
  chief_accountant: 'Ерөнхий нягтлан',
  accountant: 'Нягтлан бодогч',
  cashier: 'Кассчин',
  viewer: 'Зөвхөн харах',
};

export const CreateCompanyInput = z.object({
  name: z.string().min(2).max(200),
  /** Хуулийн этгээдийн регистр: 7 оронтой */
  registrationNumber: z.string().regex(/^\d{7}$/, 'Регистрийн дугаар 7 оронтой байна'),
  isVatPayer: z.boolean().default(false),
  /** Тайлант жилийн эхлэх сар (Монголд ихэвчлэн 1) */
  fiscalYearStartMonth: z.number().int().min(1).max(12).default(1),
  /** Анхны тайлант үе үүсгэх он */
  startYear: z.number().int().min(2000).max(2100),
});
export type CreateCompanyInput = z.infer<typeof CreateCompanyInput>;

export const CompanySummary = z.object({
  id: uuid,
  name: z.string(),
  registrationNumber: z.string(),
  isVatPayer: z.boolean(),
  role: CompanyRole,
});
export type CompanySummary = z.infer<typeof CompanySummary>;

export const MeResponse = z.object({
  user: UserDto,
  companies: z.array(CompanySummary),
  /** 2FA идэвхтэй эсэх */
  mfaEnabled: z.boolean(),
  /** Платформын админ (SaaS оператор) эсэх — вэбд админ цэс харуулна */
  isPlatformAdmin: z.boolean(),
});
export type MeResponse = z.infer<typeof MeResponse>;
