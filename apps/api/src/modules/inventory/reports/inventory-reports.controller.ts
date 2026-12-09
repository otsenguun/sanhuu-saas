import { RequiresModule } from '../../../common/requires-module';
import { Controller, Get, Query } from '@nestjs/common';
import {
  ItemCardQuery,
  type ItemCardReport,
  StockBalanceQuery,
  type StockBalanceReport,
  StockSummaryQuery,
  type StockSummaryReport,
} from '@sanhuu/shared';
import { ZodPipe } from '../../../common/zod.pipe';
import { type CompanyContext, CurrentCompany, TenantScoped } from '../../../platform/auth/tenant';
import { InventoryReportsService } from './inventory-reports.service';

@RequiresModule('inventory')
@Controller('inventory/reports')
export class InventoryReportsController {
  constructor(private readonly svc: InventoryReportsService) {}

  @Get('balance')
  @TenantScoped()
  balance(@CurrentCompany() c: CompanyContext, @Query(new ZodPipe(StockBalanceQuery)) q: StockBalanceQuery): Promise<StockBalanceReport> {
    return this.svc.balance(c.id, q);
  }

  @Get('summary')
  @TenantScoped()
  summary(@CurrentCompany() c: CompanyContext, @Query(new ZodPipe(StockSummaryQuery)) q: StockSummaryQuery): Promise<StockSummaryReport> {
    return this.svc.summary(c.id, q);
  }

  @Get('item-card')
  @TenantScoped()
  itemCard(@CurrentCompany() c: CompanyContext, @Query(new ZodPipe(ItemCardQuery)) q: ItemCardQuery): Promise<ItemCardReport> {
    return this.svc.itemCard(c.id, q);
  }
}
