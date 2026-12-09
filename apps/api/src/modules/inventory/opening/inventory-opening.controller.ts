import { RequiresModule } from '../../../common/requires-module';
import { Body, Controller, Get, Post } from '@nestjs/common';
import { type InventoryDocument, InventoryOpeningInput, type InventoryOpeningOverview } from '@sanhuu/shared';
import { ZodPipe } from '../../../common/zod.pipe';
import { type AuthUser, type CompanyContext, CurrentCompany, CurrentUser, TenantScoped } from '../../../platform/auth/tenant';
import { INVENTORY_WRITE_ROLES } from '../inventory.constants';
import { InventoryOpeningService } from './inventory-opening.service';

@RequiresModule('inventory')
@Controller('inventory/opening-balances')
export class InventoryOpeningController {
  constructor(private readonly svc: InventoryOpeningService) {}

  @Get()
  @TenantScoped()
  overview(@CurrentCompany() company: CompanyContext): Promise<InventoryOpeningOverview> {
    return this.svc.overview(company.id);
  }

  @Post()
  @TenantScoped(...INVENTORY_WRITE_ROLES)
  create(
    @CurrentCompany() company: CompanyContext,
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(InventoryOpeningInput)) body: InventoryOpeningInput,
  ): Promise<InventoryDocument> {
    return this.svc.create(company.id, user.id, body);
  }
}
