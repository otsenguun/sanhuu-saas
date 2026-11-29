import type { RegistryLookupResult } from '@sanhuu/shared';

/**
 * Татварын бүртгэлээс (регистрээр) байгууллага/иргэний мэдээлэл татах adapter.
 * Nest DI token болгон ашиглана — тестэд `overrideProvider(RegistryLookupClient)`-оор хуурамчаар сольно.
 * Хэрэгжүүлэлт алдаа шидэж болно; `RegistryLookupService` бүгдийг `found: false` болгоно.
 * `regNo` нь аль хэдийн жигдлэгдсэн (trim + том үсэг) бөгөөд хэлбэр нь шалгагдсан байна.
 */
export abstract class RegistryLookupClient {
  abstract lookup(regNo: string): Promise<RegistryLookupResult>;
}

export const notFoundResult = (regNo: string): RegistryLookupResult => ({
  found: false,
  registrationNumber: regNo,
  name: null,
  isVatPayer: null,
  isCityTaxPayer: null,
});
