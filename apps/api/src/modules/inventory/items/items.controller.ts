import { RequiresModule } from '../../../common/requires-module';
import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { type Item, ItemInput, ItemListQuery, type Paginated } from '@sanhuu/shared';
import { ZodPipe } from '../../../common/zod.pipe';
import { type CompanyContext, CurrentCompany, TenantScoped } from '../../../platform/auth/tenant';
import { INVENTORY_WRITE_ROLES } from '../inventory.constants';
import { ItemsService } from './items.service';

@RequiresModule('inventory')
@Controller('inventory/items')
export class ItemsController {
  constructor(private readonly svc: ItemsService) {}

  @Get()
  @TenantScoped()
  list(@CurrentCompany() c: CompanyContext, @Query(new ZodPipe(ItemListQuery)) q: ItemListQuery): Promise<Paginated<Item>> {
    return this.svc.list(c.id, q);
  }

  @Post()
  @TenantScoped(...INVENTORY_WRITE_ROLES)
  create(@CurrentCompany() c: CompanyContext, @Body(new ZodPipe(ItemInput)) body: ItemInput): Promise<Item> {
    return this.svc.create(c.id, body);
  }

  @Get(':id')
  @TenantScoped()
  get(@CurrentCompany() c: CompanyContext, @Param('id', ParseUUIDPipe) id: string): Promise<Item> {
    return this.svc.get(c.id, id);
  }

  @Put(':id')
  @TenantScoped(...INVENTORY_WRITE_ROLES)
  update(@CurrentCompany() c: CompanyContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(ItemInput)) body: ItemInput): Promise<Item> {
    return this.svc.update(c.id, id, body);
  }
}
