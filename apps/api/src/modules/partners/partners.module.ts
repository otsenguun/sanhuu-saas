import { Module } from '@nestjs/common';
import { PartnersController } from './partners.controller';
import { PartnersService } from './partners.service';
import { EbarimtRegistryLookupClient } from './registry/ebarimt-registry-lookup.client';
import { RegistryLookupClient } from './registry/registry-lookup.client';
import { RegistryLookupService } from './registry/registry-lookup.service';

/**
 * Эзэмшигч: partners агент (Iteration 2). Харилцагч, регистрээр хайх.
 * Бусад модуль: `imports: [PartnersModule]` → `PartnersService.assertUsablePartner(tx, companyId, partnerId)`.
 * Регистрийн гадны сервис: `RegistryLookupClient` provider-ийг солиход хангалттай (тест, өөр эх үүсвэр).
 */
@Module({
  controllers: [PartnersController],
  providers: [
    PartnersService,
    RegistryLookupService,
    { provide: RegistryLookupClient, useClass: EbarimtRegistryLookupClient },
  ],
  exports: [PartnersService, RegistryLookupService],
})
export class PartnersModule {}
