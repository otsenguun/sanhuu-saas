import { z } from 'zod';
import { uuid } from './common';

/**
 * Харилцагч (Iteration 2). Бүх endpoint: Bearer + X-Company-Id.
 *   GET   /api/partners?search&type&role&isActive&page&pageSize -> Paginated<Partner>
 *         search: нэр, регистр, код дээр ILIKE
 *   POST  /api/partners        CreatePartnerInput -> Partner   (201; ижил регистр компанид давхардвал 409)
 *   GET   /api/partners/:id    -> Partner
 *   PATCH /api/partners/:id    UpdatePartnerInput -> Partner
 *   GET   /api/partners/lookup?regNo=1234567 -> RegistryLookupResult
 *         Татварын (e-barimt) нээлттэй мэдээллээс байгууллагын нэр, НӨАТ төлөгч эсэхийг татна.
 *         Гадны сервис унасан/олдоогүй үед found=false (алдаа шидэхгүй).
 * Бичих эрх: owner, chief_accountant, accountant, cashier. Унших: бүх гишүүн.
 */
export const PartnerType = z.enum(['organization', 'individual']);
export type PartnerType = z.infer<typeof PartnerType>;
export const PartnerTypeLabel: Record<PartnerType, string> = {
  organization: 'Байгууллага',
  individual: 'Хувь хүн',
};

/** Байгууллага: 7 оронтой тоо. Хувь хүн: 2 кирилл үсэг + 8 тоо (жишээ: УБ12345678) */
export const ORG_REGNO_REGEX = /^\d{7}$/;
export const PERSON_REGNO_REGEX = /^[А-ЯЁӨҮ]{2}\d{8}$/;

const partnerFields = {
  type: PartnerType,
  name: z.string().trim().min(2).max(200),
  registrationNumber: z.string().trim().toUpperCase().nullable().optional(),
  isVatPayer: z.boolean().default(false),
  isCustomer: z.boolean().default(true),
  isSupplier: z.boolean().default(false),
  /** Банкны дансны дугаарууд — хуулга импортод харилцагчийг танихад (тулгасан дансыг систем автоматаар нэмнэ) */
  bankAccounts: z.array(z.string().trim().min(3).max(64)).max(20).default([]),
  phone: z.string().max(50).nullable().optional(),
  email: z.string().email().nullable().optional(),
  address: z.string().max(500).nullable().optional(),
  note: z.string().max(1000).nullable().optional(),
};

const regnoValid = (p: { type?: PartnerType; registrationNumber?: string | null }) =>
  !p.registrationNumber ||
  !p.type ||
  (p.type === 'organization' ? ORG_REGNO_REGEX : PERSON_REGNO_REGEX).test(p.registrationNumber);
const regnoMessage = {
  message: 'Регистрийн дугаар буруу (байгууллага: 7 оронтой, хувь хүн: УБ12345678)',
  path: ['registrationNumber'],
};

export const CreatePartnerInput = z.object(partnerFields).refine(regnoValid, regnoMessage);
export type CreatePartnerInput = z.infer<typeof CreatePartnerInput>;

/** Default-гүй (илгээгээгүй талбар өөрчлөгдөхгүй). type+registrationNumber хоёулаа ирвэл тулгана,
 *  нэг нь л ирвэл сервер одоогийн утгатай нь тулгаж шалгана. */
export const UpdatePartnerInput = z
  .object({
    type: PartnerType.optional(),
    name: z.string().trim().min(2).max(200).optional(),
    registrationNumber: z.string().trim().toUpperCase().nullable().optional(),
    isVatPayer: z.boolean().optional(),
    isCustomer: z.boolean().optional(),
    isSupplier: z.boolean().optional(),
    bankAccounts: z.array(z.string().trim().min(3).max(64)).max(20).optional(),
    phone: z.string().max(50).nullable().optional(),
    email: z.string().email().nullable().optional(),
    address: z.string().max(500).nullable().optional(),
    note: z.string().max(1000).nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .refine(regnoValid, regnoMessage);
export type UpdatePartnerInput = z.infer<typeof UpdatePartnerInput>;

export const Partner = z.object({
  id: uuid,
  /** Автоматаар олгоно: "Х-00001" */
  code: z.string(),
  type: PartnerType,
  name: z.string(),
  registrationNumber: z.string().nullable(),
  isVatPayer: z.boolean(),
  isCustomer: z.boolean(),
  isSupplier: z.boolean(),
  bankAccounts: z.array(z.string()),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  address: z.string().nullable(),
  note: z.string().nullable(),
  isActive: z.boolean(),
  createdAt: z.string(),
});
export type Partner = z.infer<typeof Partner>;

export const PartnerQuery = z.object({
  search: z.string().optional(),
  type: PartnerType.optional(),
  role: z.enum(['customer', 'supplier']).optional(),
  isActive: z.enum(['true', 'false']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
export type PartnerQuery = z.infer<typeof PartnerQuery>;

export const RegistryLookupResult = z.object({
  found: z.boolean(),
  registrationNumber: z.string(),
  name: z.string().nullable(),
  isVatPayer: z.boolean().nullable(),
  isCityTaxPayer: z.boolean().nullable(),
});
export type RegistryLookupResult = z.infer<typeof RegistryLookupResult>;
