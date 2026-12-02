import type { CompanyRole } from '@sanhuu/shared';

/** Баримт, бараа, агуулах бичих эрх. Унших — компанийн бүх гишүүн. */
export const INVENTORY_WRITE_ROLES: CompanyRole[] = ['owner', 'chief_accountant', 'accountant'];
/** Тохиргоо өөрчлөх */
export const INVENTORY_SETTINGS_ROLES: CompanyRole[] = ['owner', 'chief_accountant'];
