import type { CompanyRole } from '@sanhuu/shared';

/** Харилцагч, мөнгөн хөрөнгө (касс, харилцах, загвар, баримт) бичих эрх */
export const canWriteTreasury = (role: CompanyRole | undefined): boolean =>
  role === 'owner' || role === 'chief_accountant' || role === 'accountant' || role === 'cashier';

/** Тайлант жил нээх, үе хаах эрх */
export const canManagePeriods = (role: CompanyRole | undefined): boolean => role === 'owner' || role === 'chief_accountant';

/** Захиалгын төлбөр төлөх (checkout) — зөвхөн эзэмшигч */
export const canPayBilling = (role: CompanyRole | undefined): boolean => role === 'owner';

/** Захиалгын нэхэмжлэх харах */
export const canViewBillingInvoices = (role: CompanyRole | undefined): boolean => role === 'owner' || role === 'chief_accountant';

/** Эхний үлдэгдэл оруулах, дансны тайлангийн мөр тохируулах */
export const canManageStatements = (role: CompanyRole | undefined): boolean => role === 'owner' || role === 'chief_accountant';

export const NO_TREASURY_WRITE ='Энэ үйлдлийг хийх эрх танд байхгүй (зөвхөн харах эрхтэй)';

/** Нэхэмжлэх, төлбөрийн тулгалт бичих (кассчин биш) */
export const canWriteInvoicing = (role: CompanyRole | undefined): boolean =>
  role === 'owner' || role === 'chief_accountant' || role === 'accountant';

/** Борлуулалтын тохиргоо (авлага, өглөг, НӨАТ-ын данс) */
export const canManageInvoicingSettings = (role: CompanyRole | undefined): boolean => role === 'owner' || role === 'chief_accountant';

/** Excel импортын хуудас харах (owner, chief_accountant, accountant) */
export const canViewImport = (role: CompanyRole | undefined): boolean => role === 'owner' || role === 'chief_accountant' || role === 'accountant';

/** Гишүүд, урилга, үйлдлийн түүх харах */
export const canViewMembers = (role: CompanyRole | undefined): boolean => role === 'owner' || role === 'chief_accountant';
export const canViewAuditLog = canViewMembers;
/** Гишүүн урих, эрх өөрчлөх, хасах */
export const canManageMembers = (role: CompanyRole | undefined): boolean => role === 'owner';

/** Ledger-д бичих (журнал, ханш, ханшийн тэгшитгэл) — backend LEDGER_WRITE_ROLES */
export const canWriteLedger = (role: CompanyRole | undefined): boolean =>
  role === 'owner' || role === 'chief_accountant' || role === 'accountant';
