import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import {
  CreateTransactionTemplateInput,
  type TransactionTemplate,
  UpdateTransactionTemplateInput,
} from '@sanhuu/shared';
import { ZodPipe } from '../../../common/zod.pipe';
import { type CompanyContext, CurrentCompany, TenantScoped } from '../../../platform/auth/tenant';
import { TREASURY_WRITE_ROLES } from '../treasury.common';
import { TemplatesService } from './templates.service';

@Controller('treasury/templates')
export class TemplatesController {
  constructor(private readonly service: TemplatesService) {}

  @Get()
  @TenantScoped()
  list(@CurrentCompany() company: CompanyContext): Promise<TransactionTemplate[]> {
    return this.service.list(company.id);
  }

  @Post()
  @TenantScoped(...TREASURY_WRITE_ROLES)
  create(
    @CurrentCompany() company: CompanyContext,
    @Body(new ZodPipe(CreateTransactionTemplateInput)) body: CreateTransactionTemplateInput,
  ): Promise<TransactionTemplate> {
    return this.service.create(company.id, body);
  }

  @Patch(':id')
  @TenantScoped(...TREASURY_WRITE_ROLES)
  update(
    @CurrentCompany() company: CompanyContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(UpdateTransactionTemplateInput)) body: UpdateTransactionTemplateInput,
  ): Promise<TransactionTemplate> {
    return this.service.update(company.id, id, body);
  }
}
