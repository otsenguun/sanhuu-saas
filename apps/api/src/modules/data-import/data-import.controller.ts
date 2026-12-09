import { Body, Controller, HttpCode, Post, Query } from '@nestjs/common';
import {
  type DataImportKind,
  type DataImportResult,
  OpeningBalanceImportBody,
} from '@sanhuu/shared';
import { z } from 'zod';
import { RequiresModule } from '../../common/requires-module';
import { ZodPipe } from '../../common/zod.pipe';
import { type AuthUser, type CompanyContext, CurrentCompany, CurrentUser, TenantScoped } from '../../platform/auth/tenant';
import { STATEMENTS_SETUP_ROLES } from '../statements/statements.common';
import { DataImportService } from './data-import.service';
import { IMPORT_ROLES } from './data-import.constants';

/** Мөрийг ZodPipe-аар зөвхөн дугтуйд (rows: 1..5000 массив) шалгана; мөр бүрийг сервис өөрөө safeParse хийж мөрийн алдаа болгоно */
const MAX_ROWS = 5000;
const RowsEnvelope = z.object({ rows: z.array(z.unknown()).min(1).max(MAX_ROWS) });
type RowsEnvelope = z.infer<typeof RowsEnvelope>;
const OpeningEnvelope = z.object({
  date: OpeningBalanceImportBody.shape.date,
  rows: z.array(z.unknown()).min(1).max(MAX_ROWS),
});
type OpeningEnvelope = z.infer<typeof OpeningEnvelope>;
/** dryRun заавал (алдаатайгаар бодит бичилт хийхээс сэргийлнэ) */
const DryRunQuery = z.object({ dryRun: z.enum(['true', 'false'], { message: 'dryRun=true|false заавал өгнө' }) });
type DryRunQuery = z.infer<typeof DryRunQuery>;

/**
 * POST /api/import/{kind}?dryRun=true|false. Kind бүр тусдаа route — модулийн эрх (багц) зөвхөн тухайн kind-д хамаарна.
 * Амжилттай бол 200 + DataImportResult. dryRun=false + алдаатай: 400, body = DataImportResult (errors-той).
 */
@Controller('import')
export class DataImportController {
  constructor(private readonly svc: DataImportService) {}

  private run(
    kind: DataImportKind,
    c: CompanyContext,
    u: AuthUser,
    q: DryRunQuery,
    rows: unknown[],
    date?: string,
  ): Promise<DataImportResult> {
    return this.svc.run(kind, c.id, u.id, q.dryRun === 'true', rows, date);
  }

  @Post('partners')
  @HttpCode(200)
  @TenantScoped(...IMPORT_ROLES)
  partners(
    @CurrentCompany() c: CompanyContext,
    @CurrentUser() u: AuthUser,
    @Query(new ZodPipe(DryRunQuery)) q: DryRunQuery,
    @Body(new ZodPipe(RowsEnvelope)) body: RowsEnvelope,
  ) {
    return this.run('partners', c, u, q, body.rows);
  }

  @Post('items')
  @HttpCode(200)
  @RequiresModule('inventory')
  @TenantScoped(...IMPORT_ROLES)
  items(
    @CurrentCompany() c: CompanyContext,
    @CurrentUser() u: AuthUser,
    @Query(new ZodPipe(DryRunQuery)) q: DryRunQuery,
    @Body(new ZodPipe(RowsEnvelope)) body: RowsEnvelope,
  ) {
    return this.run('items', c, u, q, body.rows);
  }

  @Post('employees')
  @HttpCode(200)
  @RequiresModule('payroll')
  @TenantScoped(...IMPORT_ROLES)
  employees(
    @CurrentCompany() c: CompanyContext,
    @CurrentUser() u: AuthUser,
    @Query(new ZodPipe(DryRunQuery)) q: DryRunQuery,
    @Body(new ZodPipe(RowsEnvelope)) body: RowsEnvelope,
  ) {
    return this.run('employees', c, u, q, body.rows);
  }

  @Post('fixed_assets')
  @HttpCode(200)
  @RequiresModule('fixed_assets')
  @TenantScoped(...IMPORT_ROLES)
  fixedAssets(
    @CurrentCompany() c: CompanyContext,
    @CurrentUser() u: AuthUser,
    @Query(new ZodPipe(DryRunQuery)) q: DryRunQuery,
    @Body(new ZodPipe(RowsEnvelope)) body: RowsEnvelope,
  ) {
    return this.run('fixed_assets', c, u, q, body.rows);
  }

  @Post('opening_balances')
  @HttpCode(200)
  @TenantScoped(...STATEMENTS_SETUP_ROLES)
  openingBalances(
    @CurrentCompany() c: CompanyContext,
    @CurrentUser() u: AuthUser,
    @Query(new ZodPipe(DryRunQuery)) q: DryRunQuery,
    @Body(new ZodPipe(OpeningEnvelope)) body: OpeningEnvelope,
  ) {
    return this.run('opening_balances', c, u, q, body.rows, body.date);
  }
}
