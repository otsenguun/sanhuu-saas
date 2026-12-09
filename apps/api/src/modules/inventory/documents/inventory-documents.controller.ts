import { RequiresModule } from '../../../common/requires-module';
import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import {
  CancelInventoryDocumentInput,
  type InventoryDocument,
  InventoryDocumentInput,
  InventoryDocumentListQuery,
  type InventoryDocumentSummary,
  type Paginated,
} from '@sanhuu/shared';
import { ZodPipe } from '../../../common/zod.pipe';
import { type AuthUser, type CompanyContext, CurrentCompany, CurrentUser, TenantScoped } from '../../../platform/auth/tenant';
import { INVENTORY_WRITE_ROLES } from '../inventory.constants';
import { InventoryPostingService } from '../posting/inventory-posting.service';
import { InventoryDocumentsService } from './inventory-documents.service';

@RequiresModule('inventory')
@Controller('inventory/documents')
export class InventoryDocumentsController {
  constructor(
    private readonly documents: InventoryDocumentsService,
    private readonly posting: InventoryPostingService,
  ) {}

  @Get()
  @TenantScoped()
  list(
    @CurrentCompany() company: CompanyContext,
    @Query(new ZodPipe(InventoryDocumentListQuery)) q: InventoryDocumentListQuery,
  ): Promise<Paginated<InventoryDocumentSummary>> {
    return this.documents.list(company.id, q);
  }

  @Post()
  @TenantScoped(...INVENTORY_WRITE_ROLES)
  create(
    @CurrentCompany() company: CompanyContext,
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(InventoryDocumentInput)) body: InventoryDocumentInput,
  ): Promise<InventoryDocument> {
    return this.documents.create(company.id, user.id, body);
  }

  @Get(':id')
  @TenantScoped()
  get(@CurrentCompany() company: CompanyContext, @Param('id', ParseUUIDPipe) id: string): Promise<InventoryDocument> {
    return this.documents.get(company.id, id);
  }

  @Put(':id')
  @TenantScoped(...INVENTORY_WRITE_ROLES)
  update(
    @CurrentCompany() company: CompanyContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(InventoryDocumentInput)) body: InventoryDocumentInput,
  ): Promise<InventoryDocument> {
    return this.documents.update(company.id, id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  @TenantScoped(...INVENTORY_WRITE_ROLES)
  async remove(@CurrentCompany() company: CompanyContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.documents.remove(company.id, id);
  }

  @Post(':id/post')
  @HttpCode(200)
  @TenantScoped(...INVENTORY_WRITE_ROLES)
  post(
    @CurrentCompany() company: CompanyContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<InventoryDocument> {
    return this.posting.post(company.id, id, user.id);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @TenantScoped(...INVENTORY_WRITE_ROLES)
  cancel(
    @CurrentCompany() company: CompanyContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(CancelInventoryDocumentInput)) body: CancelInventoryDocumentInput,
  ): Promise<InventoryDocument> {
    return this.posting.cancel(company.id, id, user.id, body);
  }
}
