import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import {
  CancelCashDocumentInput,
  type CashDocument,
  CashDocumentInput,
  CashDocumentQuery,
  type Paginated,
} from '@sanhuu/shared';
import { ZodPipe } from '../../../common/zod.pipe';
import { type AuthUser, type CompanyContext, CurrentCompany, CurrentUser, TenantScoped } from '../../../platform/auth/tenant';
import { TREASURY_WRITE_ROLES } from '../treasury.common';
import { DocumentsService } from './documents.service';

@Controller('treasury/documents')
export class DocumentsController {
  constructor(private readonly documents: DocumentsService) {}

  @Get()
  @TenantScoped()
  list(
    @CurrentCompany() company: CompanyContext,
    @Query(new ZodPipe(CashDocumentQuery)) q: CashDocumentQuery,
  ): Promise<Paginated<CashDocument>> {
    return this.documents.list(company.id, q);
  }

  @Post()
  @TenantScoped(...TREASURY_WRITE_ROLES)
  create(
    @CurrentCompany() company: CompanyContext,
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(CashDocumentInput)) body: CashDocumentInput,
  ): Promise<CashDocument> {
    return this.documents.create(company.id, user.id, body);
  }

  @Get(':id')
  @TenantScoped()
  get(@CurrentCompany() company: CompanyContext, @Param('id', ParseUUIDPipe) id: string): Promise<CashDocument> {
    return this.documents.get(company.id, id);
  }

  @Put(':id')
  @TenantScoped(...TREASURY_WRITE_ROLES)
  update(
    @CurrentCompany() company: CompanyContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(CashDocumentInput)) body: CashDocumentInput,
  ): Promise<CashDocument> {
    return this.documents.update(company.id, id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  @TenantScoped(...TREASURY_WRITE_ROLES)
  async remove(@CurrentCompany() company: CompanyContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.documents.remove(company.id, id);
  }

  @Post(':id/post')
  @HttpCode(200)
  @TenantScoped(...TREASURY_WRITE_ROLES)
  post(
    @CurrentCompany() company: CompanyContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<CashDocument> {
    return this.documents.post(company.id, id, user.id);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @TenantScoped(...TREASURY_WRITE_ROLES)
  cancel(
    @CurrentCompany() company: CompanyContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(CancelCashDocumentInput)) body: CancelCashDocumentInput,
  ): Promise<CashDocument> {
    return this.documents.cancel(company.id, id, user.id, body);
  }
}
