import { BadRequestException, HttpException, Injectable } from '@nestjs/common';
import {
  AssetInput,
  CreatePartnerInput,
  type DataImportKind,
  type DataImportResult,
  EmployeeImportRow,
  EmployeeInput,
  FixedAssetImportRow,
  ItemImportRow,
  ItemInput,
  OpeningBalanceImportRow,
  PartnerImportRow,
} from '@sanhuu/shared';
import { eq } from 'drizzle-orm';
import { DbService, type Tx } from '../../db/db.service';
import { accounts, assetCategories, assets, employees, items, orgUnits, partners } from '../../db/schema';
import { AssetsService } from '../fixed-assets/assets/assets.service';
import { FaSettingsService } from '../fixed-assets/settings/fa-settings.service';
import { ItemsService } from '../inventory/items/items.service';
import { assertAccounts } from '../invoicing/invoicing.common';
import { PG_UNIQUE_VIOLATION, pgErrorCode } from '../ledger/ledger.common';
import { normalizeRegNo } from '../partners/domain/regno';
import { PartnersService } from '../partners/partners.service';
import { EmployeesService } from '../payroll/employees/employees.service';
import { OrgUnitsService } from '../payroll/org-units/org-units.service';
import { InsuredTypesService } from '../payroll/parameters/insured-types.service';
import { normalizeOpeningLines, openingImbalanceMessage } from '../statements/domain/opening';
import { OpeningBalancesService } from '../statements/opening/opening-balances.service';
import {
  blankToNull,
  checkDuplicate,
  dec,
  exceptionText,
  ImportDecimal,
  ImportErrors,
  money,
  normKey,
  parseRow,
  UniqueTracker,
} from './domain/import-rows';

/** Шалгалтын үр дүн + (алдаагүй бол) бичих үйлдэл */
interface Plan {
  errors: ImportErrors;
  totals: { debit: string; credit: string } | null;
  /** Бичих үйлдэл: үүссэн тоог буцаана. Мөр дотор алдаа гарвал ImportAbort шиднэ. */
  execute: (tx: Tx) => Promise<number>;
  /** dryRun үед ч (rollback-тай) ажиллуулах эсэх — зөвхөн opening_balances (үе/огнооны шалгалт DB-д) */
  executeOnDryRun: boolean;
}

/** Бичих үед гарсан алдаа — transaction-ийг буцааж, алдаануудыг үр дүнд оруулна */
class ImportAbort extends Error {
  constructor(readonly errors: { row: number; field: string | null; message: string }[]) {
    super('import aborted');
  }
}

/** dryRun-ийн бичилтийг (opening) буцаахад ашиглах тэмдэг */
class DryRunRollback extends Error {
  constructor(readonly created: number) {
    super('dry run rollback');
  }
}

const noopExecute = async (): Promise<number> => 0;

@Injectable()
export class DataImportService {
  constructor(
    private readonly dbs: DbService,
    private readonly partnersSvc: PartnersService,
    private readonly itemsSvc: ItemsService,
    private readonly employeesSvc: EmployeesService,
    private readonly orgUnitsSvc: OrgUnitsService,
    private readonly insuredTypes: InsuredTypesService,
    private readonly assetsSvc: AssetsService,
    private readonly faSettings: FaSettingsService,
    private readonly openingSvc: OpeningBalancesService,
  ) {}

  /**
   * Бүгд эсвэл юу ч үгүй. dryRun=true: үр дүнг (алдаатай ч) буцаана. dryRun=false + алдаатай: BadRequestException(result) —
   * HTTP 400, body нь шууд DataImportResult.
   */
  async run(
    kind: DataImportKind,
    companyId: string,
    userId: string,
    dryRun: boolean,
    rows: unknown[],
    date?: string,
  ): Promise<DataImportResult> {
    const base = { kind, dryRun, total: rows.length };
    let totals: DataImportResult['totals'] = null;
    let created = 0;
    let errors: DataImportResult['errors'] = [];
    try {
      created = await this.dbs.withTenant(companyId, async (tx) => {
        const plan = await this.plan(kind, tx, companyId, userId, rows, date);
        totals = plan.totals;
        errors = plan.errors.list;
        // dryRun: ямар ч тохиолдолд transaction-ийг буцаана (lazy seed зэрэг дам бичилт ч үлдэхгүй)
        if (errors.length > 0) {
          if (dryRun) throw new DryRunRollback(0);
          return 0;
        }
        if (dryRun && !plan.executeOnDryRun) throw new DryRunRollback(0);
        const n = await plan.execute(tx);
        if (dryRun) throw new DryRunRollback(n);
        return n;
      });
    } catch (e) {
      if (e instanceof DryRunRollback) {
        created = 0;
      } else if (e instanceof ImportAbort) {
        errors = e.errors;
        created = 0;
      } else {
        throw e;
      }
    }
    const result: DataImportResult = { ...base, created: dryRun ? 0 : created, errors, totals };
    if (!dryRun && errors.length > 0) throw new BadRequestException(result);
    return result;
  }

  private plan(kind: DataImportKind, tx: Tx, companyId: string, userId: string, rows: unknown[], date?: string): Promise<Plan> {
    switch (kind) {
      case 'partners':
        return this.planPartners(tx, companyId, rows);
      case 'items':
        return this.planItems(tx, companyId, rows);
      case 'employees':
        return this.planEmployees(tx, companyId, rows);
      case 'fixed_assets':
        return this.planAssets(tx, companyId, userId, rows);
      case 'opening_balances':
        return this.planOpening(tx, companyId, userId, rows, date);
    }
  }

  // ------------------------------------------------------------------ partners

  private async planPartners(tx: Tx, companyId: string, rows: unknown[]): Promise<Plan> {
    const errors = new ImportErrors();
    const existing = new Set(
      (await tx.select({ r: partners.registrationNumber }).from(partners).where(eq(partners.companyId, companyId)))
        .map((x) => x.r)
        .filter((x): x is string => !!x)
        .map((x) => x.toUpperCase()),
    );
    const tracker = new UniqueTracker();
    const valid: Valid<CreatePartnerInput>[] = [];
    rows.forEach((raw, i) => {
      const rowNo = i + 1;
      const mark = errors.count;
      const row = parseRow(PartnerImportRow, raw, rowNo, errors);
      if (!row) return;
      const regNo = normalizeRegNo(blankToNull(row.registrationNumber));
      const bank = blankToNull(row.bankAccount);
      const input = parseRow(
        CreatePartnerInput,
        {
          type: row.type,
          name: row.name,
          registrationNumber: regNo,
          isVatPayer: row.isVatPayer,
          isCustomer: row.isCustomer,
          isSupplier: row.isSupplier,
          bankAccounts: bank ? [bank] : [],
          phone: blankToNull(row.phone),
          email: blankToNull(row.email),
          address: blankToNull(row.address),
        },
        rowNo,
        errors,
        { bankAccounts: 'bankAccount' },
      );
      checkDuplicate({ field: 'registrationNumber', label: 'Регистрийн дугаар', key: regNo, display: regNo ?? '' }, rowNo, tracker, existing, errors);
      if (input && !errors.since(mark)) valid.push({ rowNo, input });
    });
    return {
      errors,
      totals: null,
      executeOnDryRun: false,
      execute: (tx2) => this.insertAll(valid, (input) => this.partnersSvc.createInTx(tx2, companyId, input)),
    };
  }

  // ------------------------------------------------------------------ items

  private async planItems(tx: Tx, companyId: string, rows: unknown[]): Promise<Plan> {
    const errors = new ImportErrors();
    const existing = new Set((await tx.select({ c: items.code }).from(items).where(eq(items.companyId, companyId))).map((x) => x.c));
    const accountByCode = await this.accountsByCode(tx, companyId);
    const accountProblem = new Map<string, string | null>();
    const tracker = new UniqueTracker();
    const valid: Valid<ItemInput>[] = [];
    for (let i = 0; i < rows.length; i++) {
      const rowNo = i + 1;
      const mark = errors.count;
      const row = parseRow(ItemImportRow, rows[i], rowNo, errors);
      if (!row) continue;
      checkDuplicate({ field: 'code', label: 'Барааны код', key: row.code, display: row.code }, rowNo, tracker, existing, errors);

      let accountId: string | null = null;
      const accCode = blankToNull(row.inventoryAccountCode);
      if (accCode) {
        const acc = accountByCode.get(accCode);
        if (!acc) {
          errors.add(rowNo, 'inventoryAccountCode', `Дансны код олдсонгүй: ${accCode}`);
        } else {
          if (!accountProblem.has(acc.id)) {
            accountProblem.set(
              acc.id,
              await this.accountProblem(tx, companyId, { accountId: acc.id, label: 'Бараа материалын данс', types: ['asset'], noCashBank: true }),
            );
          }
          const problem = accountProblem.get(acc.id);
          if (problem) errors.add(rowNo, 'inventoryAccountCode', problem);
          else accountId = acc.id;
        }
      }
      const input = parseRow(
        ItemInput,
        {
          code: row.code,
          name: row.name,
          type: row.type,
          unit: row.unit,
          barcode: blankToNull(row.barcode),
          inventoryAccountId: accountId,
          salesPrice: row.salesPrice === null ? null : money(dec(row.salesPrice)),
        },
        rowNo,
        errors,
      );
      if (input && !errors.since(mark)) valid.push({ rowNo, input });
    }
    return {
      errors,
      totals: null,
      executeOnDryRun: false,
      execute: (tx2) => this.insertAll(valid, (input) => this.itemsSvc.insertInTx(tx2, companyId, input)),
    };
  }

  // ------------------------------------------------------------------ employees

  private async planEmployees(tx: Tx, companyId: string, rows: unknown[]): Promise<Plan> {
    const errors = new ImportErrors();
    const emps = await tx.select({ code: employees.code, regNo: employees.registrationNumber }).from(employees).where(eq(employees.companyId, companyId));
    const existingCodes = new Set(emps.map((e) => e.code));
    const existingRegNos = new Set(emps.map((e) => e.regNo.toUpperCase()));
    const units = await tx.select().from(orgUnits).where(eq(orgUnits.companyId, companyId));
    const unitByKey = new Map(units.map((u) => [`${u.kind}:${normKey(u.name)}`, u]));
    const insuredOk = new Map<string, boolean>();
    const codeTracker = new UniqueTracker();
    const regTracker = new UniqueTracker();
    const valid: Valid<{ input: EmployeeInput; branchName: string | null; departmentName: string | null }>[] = [];

    for (let i = 0; i < rows.length; i++) {
      const rowNo = i + 1;
      const mark = errors.count;
      const row = parseRow(EmployeeImportRow, rows[i], rowNo, errors);
      if (!row) continue;
      checkDuplicate({ field: 'code', label: 'Ажилтны код', key: row.code, display: row.code }, rowNo, codeTracker, existingCodes, errors);
      checkDuplicate(
        { field: 'registrationNumber', label: 'Регистрийн дугаар', key: row.registrationNumber || null, display: row.registrationNumber },
        rowNo,
        regTracker,
        existingRegNos,
        errors,
      );
      const branchName = blankToNull(row.branchName);
      const departmentName = blankToNull(row.departmentName);
      for (const [kind, name, field] of [
        ['branch', branchName, 'branchName'],
        ['department', departmentName, 'departmentName'],
      ] as const) {
        const hit = name ? unitByKey.get(`${kind}:${normKey(name)}`) : undefined;
        if (hit && !hit.isActive) errors.add(rowNo, field, `${kind === 'branch' ? 'Салбар' : 'Хэлтэс'} идэвхгүй байна: ${name}`);
      }
      if (!insuredOk.has(row.insuredTypeCode)) insuredOk.set(row.insuredTypeCode, await this.insuredTypes.exists(row.insuredTypeCode, tx));
      if (!insuredOk.get(row.insuredTypeCode)) {
        errors.add(rowNo, 'insuredTypeCode', `Даатгуулагчийн төрлийн код олдсонгүй: ${row.insuredTypeCode}`);
      }
      const input = parseRow(
        EmployeeInput,
        {
          code: row.code,
          lastName: row.lastName,
          firstName: row.firstName,
          registrationNumber: row.registrationNumber,
          position: blankToNull(row.position),
          branchId: null, // нэрээр бичих үед шийдэнэ (find-or-create)
          departmentId: null,
          hireDate: row.hireDate,
          baseSalary: money(dec(row.baseSalary)),
          insuredTypeCode: row.insuredTypeCode,
          residency: row.residency,
          taxpayerNumber: blankToNull(row.taxpayerNumber),
          bankName: blankToNull(row.bankName),
          bankAccount: blankToNull(row.bankAccount),
          phone: blankToNull(row.phone),
        },
        rowNo,
        errors,
      );
      if (input && !errors.since(mark)) valid.push({ rowNo, input: { input, branchName, departmentName } });
    }

    return {
      errors,
      totals: null,
      executeOnDryRun: false,
      execute: async (tx2) => {
        const unitIds = new Map<string, string | null>();
        const resolve = async (kind: 'branch' | 'department', name: string | null, rowNo: number): Promise<string | null> => {
          if (!name) return null;
          const key = `${kind}:${normKey(name)}`;
          if (!unitIds.has(key)) {
            const id = await this.orgUnitsSvc.findOrCreateInTx(tx2, companyId, kind, name);
            if (id === null) throw new ImportAbort([{ row: rowNo, field: kind === 'branch' ? 'branchName' : 'departmentName', message: `Идэвхгүй: ${name}` }]);
            unitIds.set(key, id);
          }
          return unitIds.get(key)!;
        };
        let n = 0;
        for (const v of valid) {
          try {
            const branchId = await resolve('branch', v.input.branchName, v.rowNo);
            const departmentId = await resolve('department', v.input.departmentName, v.rowNo);
            await this.employeesSvc.insertInTx(tx2, companyId, { ...v.input.input, branchId, departmentId });
            n++;
          } catch (e) {
            throw this.toAbort(e, v.rowNo);
          }
        }
        return n;
      },
    };
  }

  // ------------------------------------------------------------------ fixed assets

  private async planAssets(tx: Tx, companyId: string, userId: string, rows: unknown[]): Promise<Plan> {
    const errors = new ImportErrors();
    const existing = new Set((await tx.select({ c: assets.code }).from(assets).where(eq(assets.companyId, companyId))).map((x) => x.c));
    await this.faSettings.ensure(tx, companyId); // стандарт ангиллыг (lazy) бэлдэнэ — categories endpoint-тэй ижил
    const cats = await tx.select().from(assetCategories).where(eq(assetCategories.companyId, companyId));
    const catByCode = new Map(cats.map((c) => [c.code, c]));
    const tracker = new UniqueTracker();
    const valid: Valid<AssetInput>[] = [];
    rows.forEach((raw, i) => {
      const rowNo = i + 1;
      const mark = errors.count;
      const row = parseRow(FixedAssetImportRow, raw, rowNo, errors);
      if (!row) return;
      checkDuplicate({ field: 'code', label: 'Инвентарийн дугаар', key: row.code, display: row.code }, rowNo, tracker, existing, errors);
      const cat = catByCode.get(row.categoryCode);
      if (!cat) errors.add(rowNo, 'categoryCode', `Хөрөнгийн ангиллын код олдсонгүй: ${row.categoryCode}`);
      else if (!cat.isActive) errors.add(rowNo, 'categoryCode', `Хөрөнгийн ангилал идэвхгүй байна: ${row.categoryCode}`);
      if (!cat) return;
      const input = parseRow(
        AssetInput,
        {
          code: row.code,
          name: row.name,
          categoryId: cat.id,
          acquisitionDate: row.acquisitionDate,
          inServiceDate: row.inServiceDate,
          cost: money(dec(row.cost)),
          salvageValue: money(dec(row.salvageValue)),
          method: row.method ?? cat.defaultMethod,
          usefulLifeMonths: row.usefulLifeMonths ?? cat.defaultUsefulLifeMonths,
          taxUsefulLifeMonths: row.taxUsefulLifeMonths ?? cat.taxUsefulLifeMonths,
          openingAccumulatedDepreciation: money(dec(row.openingAccumulatedDepreciation)),
          openingTaxAccumulatedDepreciation: money(dec(row.openingTaxAccumulatedDepreciation)),
          openingPeriod: blankToNull(row.openingPeriod),
          location: blankToNull(row.location),
          responsiblePerson: blankToNull(row.responsiblePerson),
        },
        rowNo,
        errors,
      );
      if (input && !errors.since(mark)) valid.push({ rowNo, input });
    });
    return {
      errors,
      totals: null,
      executeOnDryRun: false,
      execute: (tx2) => this.insertAll(valid, (input) => this.assetsSvc.insertInTx(tx2, companyId, userId, input)),
    };
  }

  // ------------------------------------------------------------------ opening balances

  private async planOpening(tx: Tx, companyId: string, userId: string, rows: unknown[], date?: string): Promise<Plan> {
    const errors = new ImportErrors();
    const accountByCode = await this.accountsByCode(tx, companyId);
    const ps = await tx.select({ id: partners.id, code: partners.code, regNo: partners.registrationNumber, isActive: partners.isActive }).from(partners).where(eq(partners.companyId, companyId));
    const partnerByKey = new Map<string, (typeof ps)[number]>();
    for (const p of ps) {
      partnerByKey.set(p.code.toUpperCase(), p);
    }
    for (const p of ps) {
      if (p.regNo) partnerByKey.set(p.regNo.toUpperCase(), p); // регистр кодоос илүү
    }

    let totalDebit = new ImportDecimal(0);
    let totalCredit = new ImportDecimal(0);
    const lines: { accountId: string; partnerId: string | null; debit: string; credit: string }[] = [];
    rows.forEach((raw, i) => {
      const rowNo = i + 1;
      const mark = errors.count;
      const row = parseRow(OpeningBalanceImportRow, raw, rowNo, errors);
      if (!row) return;
      const d = dec(row.debit);
      const c = dec(row.credit);
      if (d.isNegative()) errors.add(rowNo, 'debit', 'Дебит дүн сөрөг байж болохгүй');
      if (c.isNegative()) errors.add(rowNo, 'credit', 'Кредит дүн сөрөг байж болохгүй');
      if (d.gt(0) && c.gt(0)) errors.add(rowNo, null, 'Мөр зөвхөн дебит эсвэл кредит дүнтэй байна');
      totalDebit = totalDebit.plus(d);
      totalCredit = totalCredit.plus(c);

      const acc = accountByCode.get(row.accountCode);
      if (!acc) errors.add(rowNo, 'accountCode', `Дансны код олдсонгүй: ${row.accountCode}`);
      else if (acc.isGroup) errors.add(rowNo, 'accountCode', `${row.accountCode} ${acc.name} нь бүлэг данс тул үлдэгдэл оруулах боломжгүй`);
      else if (!acc.isActive) errors.add(rowNo, 'accountCode', `${row.accountCode} ${acc.name} данс идэвхгүй байна`);

      let partnerId: string | null = null;
      const pKey = blankToNull(row.partner);
      if (pKey) {
        const p = partnerByKey.get(pKey.toUpperCase());
        if (!p) errors.add(rowNo, 'partner', `Харилцагч олдсонгүй (регистр/код): ${pKey}`);
        else if (!p.isActive) errors.add(rowNo, 'partner', `Харилцагч идэвхгүй байна: ${pKey}`);
        else partnerId = p.id;
      }
      if (acc && !errors.since(mark)) lines.push({ accountId: acc.id, partnerId, debit: money(d), credit: money(c) });
    });

    const totals = { debit: money(totalDebit), credit: money(totalCredit) };
    if (errors.count === 0) {
      const normalized = normalizeOpeningLines(lines);
      if (normalized.lines.length === 0) errors.add(0, null, 'Бүх мөр тэг дүнтэй байна — үлдэгдэл оруулах мөр алга');
      else if (!normalized.difference.isZero()) errors.add(0, null, openingImbalanceMessage(normalized));
    }
    return {
      errors,
      totals,
      executeOnDryRun: true,
      execute: async (tx2) => {
        try {
          const res = await this.openingSvc.replaceInTx(tx2, companyId, userId, { date, lines });
          return res.lines.length;
        } catch (e) {
          throw this.toAbort(e, 0);
        }
      },
    };
  }

  // ------------------------------------------------------------------ helpers

  private async accountsByCode(tx: Tx, companyId: string) {
    const rows = await tx
      .select({ id: accounts.id, code: accounts.code, name: accounts.name, isGroup: accounts.isGroup, isActive: accounts.isActive })
      .from(accounts)
      .where(eq(accounts.companyId, companyId));
    return new Map(rows.map((a) => [a.code, a]));
  }

  /** assertAccounts-ийн алдааг мессеж болгон буцаана (null = зөв) */
  private async accountProblem(tx: Tx, companyId: string, check: Parameters<typeof assertAccounts>[2][number]): Promise<string | null> {
    try {
      await assertAccounts(tx, companyId, [check]);
      return null;
    } catch (e) {
      if (e instanceof BadRequestException) return exceptionText(e.getResponse());
      throw e;
    }
  }

  /** Бичилтийг мөр мөрөөр хийнэ; мөр дотор алдаа гарвал мөрийн дугаартай ImportAbort */
  private async insertAll<T>(valid: Valid<T>[], fn: (input: T) => Promise<unknown>): Promise<number> {
    for (const v of valid) {
      try {
        await fn(v.input);
      } catch (e) {
        throw this.toAbort(e, v.rowNo);
      }
    }
    return valid.length;
  }

  private toAbort(e: unknown, rowNo: number): unknown {
    if (e instanceof ImportAbort) return e;
    if (e instanceof HttpException) return new ImportAbort([{ row: rowNo, field: null, message: exceptionText(e.getResponse()) }]);
    if (pgErrorCode(e) === PG_UNIQUE_VIOLATION) {
      return new ImportAbort([{ row: rowNo, field: null, message: 'Давхардсан утга олдлоо (өгөгдөл зэрэг өөрчлөгдсөн байж болзошгүй)' }]);
    }
    return e;
  }
}

interface Valid<T> {
  rowNo: number;
  input: T;
}
