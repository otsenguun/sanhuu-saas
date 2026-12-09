import { RequiresModule } from '../../../common/requires-module';
import { Body, Controller, Get, Put } from '@nestjs/common';
import { type InventorySettings, InventorySettingsInput } from '@sanhuu/shared';
import { ZodPipe } from '../../../common/zod.pipe';
import { type CompanyContext, CurrentCompany, TenantScoped } from '../../../platform/auth/tenant';
import { INVENTORY_SETTINGS_ROLES } from '../inventory.constants';
import { InventorySettingsService } from './inventory-settings.service';

@RequiresModule('inventory')
@Controller('inventory/settings')
export class InventorySettingsController {
  constructor(private readonly svc: InventorySettingsService) {}

  @Get()
  @TenantScoped()
  get(@CurrentCompany() c: CompanyContext): Promise<InventorySettings> {
    return this.svc.get(c.id);
  }

  @Put()
  @TenantScoped(...INVENTORY_SETTINGS_ROLES)
  update(@CurrentCompany() c: CompanyContext, @Body(new ZodPipe(InventorySettingsInput)) body: InventorySettingsInput): Promise<InventorySettings> {
    return this.svc.update(c.id, body);
  }
}
