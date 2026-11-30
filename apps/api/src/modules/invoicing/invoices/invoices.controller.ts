import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, type Type } from '@nestjs/common';
import {
  CancelInvoiceInput,
  type Invoice,
  type InvoiceKind,
  InvoiceKindPath,
  InvoiceQuery,
  type InvoiceSummary,
  type Paginated,
  PurchaseInvoiceInput,
  SalesInvoiceInput,
} from '@sanhuu/shared';
import { ZodPipe } from '../../../common/zod.pipe';
import { type AuthUser, type CompanyContext, CurrentCompany, CurrentUser, TenantScoped } from '../../../platform/auth/tenant';
import { INVOICING_WRITE_ROLES } from '../invoicing.common';
import { InvoicesService } from './invoices.service';

/** /api/invoicing/sales-invoices ба /api/invoicing/purchase-invoices — ижил урсгал, өөр оролтын schema */
function invoiceController(kind: InvoiceKind): Type<unknown> {
  const inputSchema = kind === 'sales' ? SalesInvoiceInput : PurchaseInvoiceInput;
  type Input = PurchaseInvoiceInput;

  @Controller(`invoicing/${InvoiceKindPath[kind]}`)
  class InvoicesController {
    constructor(readonly invoices: InvoicesService) {}

    @Get()
    @TenantScoped()
    list(
      @CurrentCompany() company: CompanyContext,
      @Query(new ZodPipe(InvoiceQuery)) q: InvoiceQuery,
    ): Promise<Paginated<InvoiceSummary>> {
      return this.invoices.list(company.id, kind, q);
    }

    @Post()
    @TenantScoped(...INVOICING_WRITE_ROLES)
    create(
      @CurrentCompany() company: CompanyContext,
      @CurrentUser() user: AuthUser,
      @Body(new ZodPipe<Input>(inputSchema)) body: Input,
    ): Promise<Invoice> {
      return this.invoices.create(company.id, user.id, kind, body);
    }

    @Get(':id')
    @TenantScoped()
    get(@CurrentCompany() company: CompanyContext, @Param('id', ParseUUIDPipe) id: string): Promise<Invoice> {
      return this.invoices.get(company.id, kind, id);
    }

    @Put(':id')
    @TenantScoped(...INVOICING_WRITE_ROLES)
    update(
      @CurrentCompany() company: CompanyContext,
      @Param('id', ParseUUIDPipe) id: string,
      @Body(new ZodPipe<Input>(inputSchema)) body: Input,
    ): Promise<Invoice> {
      return this.invoices.update(company.id, kind, id, body);
    }

    @Delete(':id')
    @HttpCode(204)
    @TenantScoped(...INVOICING_WRITE_ROLES)
    async remove(@CurrentCompany() company: CompanyContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
      await this.invoices.remove(company.id, kind, id);
    }

    @Post(':id/post')
    @HttpCode(200)
    @TenantScoped(...INVOICING_WRITE_ROLES)
    post(
      @CurrentCompany() company: CompanyContext,
      @CurrentUser() user: AuthUser,
      @Param('id', ParseUUIDPipe) id: string,
    ): Promise<Invoice> {
      return this.invoices.post(company.id, kind, id, user.id);
    }

    @Post(':id/cancel')
    @HttpCode(200)
    @TenantScoped(...INVOICING_WRITE_ROLES)
    cancel(
      @CurrentCompany() company: CompanyContext,
      @CurrentUser() user: AuthUser,
      @Param('id', ParseUUIDPipe) id: string,
      @Body(new ZodPipe(CancelInvoiceInput)) body: CancelInvoiceInput,
    ): Promise<Invoice> {
      return this.invoices.cancel(company.id, kind, id, user.id, body);
    }
  }
  Object.defineProperty(InvoicesController, 'name', { value: kind === 'sales' ? 'SalesInvoicesController' : 'PurchaseInvoicesController' });
  return InvoicesController;
}

export const SalesInvoicesController = invoiceController('sales');
export const PurchaseInvoicesController = invoiceController('purchase');
