import { BadRequestException, Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import {
  CreatePartnerInput,
  type Paginated,
  type Partner,
  PartnerQuery,
  type RegistryLookupResult,
  UpdatePartnerInput,
} from '@sanhuu/shared';
import { ZodPipe } from '../../common/zod.pipe';
import { type CompanyContext, CurrentCompany, TenantScoped } from '../../platform/auth/tenant';
import { PARTNER_WRITE_ROLES } from './partners.common';
import { PartnersService } from './partners.service';
import { RegistryLookupService } from './registry/registry-lookup.service';

const partnerIdPipe = new ParseUUIDPipe({ exceptionFactory: () => new BadRequestException('Харилцагчийн ID буруу байна') });

@Controller('partners')
export class PartnersController {
  constructor(
    private readonly partners: PartnersService,
    private readonly registry: RegistryLookupService,
  ) {}

  @Get()
  @TenantScoped()
  list(
    @CurrentCompany() company: CompanyContext,
    @Query(new ZodPipe(PartnerQuery)) q: PartnerQuery,
  ): Promise<Paginated<Partner>> {
    return this.partners.list(company.id, q);
  }

  /** `:id`-аас өмнө бүртгэнэ (эс бөгөөс "lookup" нь id болж таарна) */
  @Get('lookup')
  @TenantScoped()
  lookup(@Query('regNo') regNo: unknown): Promise<RegistryLookupResult> {
    return this.registry.lookup(regNo);
  }

  @Post()
  @TenantScoped(...PARTNER_WRITE_ROLES)
  create(
    @CurrentCompany() company: CompanyContext,
    @Body(new ZodPipe(CreatePartnerInput)) body: CreatePartnerInput,
  ): Promise<Partner> {
    return this.partners.create(company.id, body);
  }

  @Get(':id')
  @TenantScoped()
  get(@CurrentCompany() company: CompanyContext, @Param('id', partnerIdPipe) id: string): Promise<Partner> {
    return this.partners.get(company.id, id);
  }

  @Patch(':id')
  @TenantScoped(...PARTNER_WRITE_ROLES)
  update(
    @CurrentCompany() company: CompanyContext,
    @Param('id', partnerIdPipe) id: string,
    @Body(new ZodPipe(UpdatePartnerInput)) body: UpdatePartnerInput,
  ): Promise<Partner> {
    return this.partners.update(company.id, id, body);
  }
}
