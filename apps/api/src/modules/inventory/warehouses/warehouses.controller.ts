import { RequiresModule } from '../../../common/requires-module';
import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { type Warehouse, WarehouseInput } from '@sanhuu/shared';
import { z } from 'zod';
import { ZodPipe } from '../../../common/zod.pipe';
import { type CompanyContext, CurrentCompany, TenantScoped } from '../../../platform/auth/tenant';
import { INVENTORY_WRITE_ROLES } from '../inventory.constants';
import { WarehousesService } from './warehouses.service';

const WarehouseListQuery = z.object({ includeInactive: z.enum(['true', 'false']).optional() });
type WarehouseListQuery = z.infer<typeof WarehouseListQuery>;

@RequiresModule('inventory')
@Controller('inventory/warehouses')
export class WarehousesController {
  constructor(private readonly svc: WarehousesService) {}

  @Get()
  @TenantScoped()
  list(@CurrentCompany() c: CompanyContext, @Query(new ZodPipe(WarehouseListQuery)) q: WarehouseListQuery): Promise<Warehouse[]> {
    return this.svc.list(c.id, q.includeInactive === 'true');
  }

  @Post()
  @TenantScoped(...INVENTORY_WRITE_ROLES)
  create(@CurrentCompany() c: CompanyContext, @Body(new ZodPipe(WarehouseInput)) body: WarehouseInput): Promise<Warehouse> {
    return this.svc.create(c.id, body);
  }

  @Put(':id')
  @TenantScoped(...INVENTORY_WRITE_ROLES)
  update(
    @CurrentCompany() c: CompanyContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(WarehouseInput)) body: WarehouseInput,
  ): Promise<Warehouse> {
    return this.svc.update(c.id, id, body);
  }
}
