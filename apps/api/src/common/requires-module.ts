import { SetMetadata } from '@nestjs/common';
import type { BillingModuleCode } from '@sanhuu/shared';

export const REQUIRES_MODULE_KEY = 'billing_requires_module';
/** Controller-ийн бичих endpoint-д багцын модуль шаардана (зөвхөн metadata; шалгалтыг billing-ийн глобал guard хийнэ) */
export const RequiresModule = (code: BillingModuleCode) => SetMetadata(REQUIRES_MODULE_KEY, code);
