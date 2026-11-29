import { BadRequestException, Body, Controller, Get, Param, Post } from '@nestjs/common';
import { CreateCompanyInput, type CompanySummary } from '@sanhuu/shared';
import { ZodPipe } from '../../common/zod.pipe';
import { Authenticated, CurrentUser, type AuthUser } from '../auth/tenant';
import { isUuid } from '../uuid';
import { CompaniesService } from './companies.service';

/** GET/POST /api/companies, GET /api/companies/:id — X-Company-Id шаардлагагүй, зөвхөн нэвтэрсэн байх. */
@Controller('companies')
@Authenticated()
export class CompaniesController {
  constructor(private readonly companies: CompaniesService) {}

  @Get()
  list(@CurrentUser() user: AuthUser): Promise<CompanySummary[]> {
    return this.companies.list(user.id);
  }

  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(CreateCompanyInput)) body: CreateCompanyInput,
  ): Promise<CompanySummary> {
    return this.companies.create(user.id, body);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id') id: string): Promise<CompanySummary> {
    if (!isUuid(id)) throw new BadRequestException('Компанийн дугаар (id) буруу байна');
    return this.companies.get(user.id, id);
  }
}
