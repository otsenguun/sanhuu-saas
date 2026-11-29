import type { CompanyRole } from '@sanhuu/shared';

/** Харилцагч, мөнгөн хөрөнгө (касс, харилцах, загвар, баримт) бичих эрх */
export const canWriteTreasury = (role: CompanyRole | undefined): boolean =>
  role === 'owner' || role === 'chief_accountant' || role === 'accountant' || role === 'cashier';

/** Тайлант жил нээх, үе хаах эрх */
export const canManagePeriods = (role: CompanyRole | undefined): boolean => role === 'owner' || role === 'chief_accountant';

export const NO_TREASURY_WRITE = 'Энэ үйлдлийг хийх эрх танд байхгүй (зөвхөн харах эрхтэй)';
