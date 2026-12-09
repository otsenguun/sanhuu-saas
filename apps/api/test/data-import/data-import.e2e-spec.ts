import { MODULE_NOT_IN_PLAN } from '@sanhuu/shared';
import { sql } from 'drizzle-orm';
import { type Client, client, createCompany, createPartner, type LedgerTestContext } from '../ledger/ledger-test-app';
import { createDataImportTestApp, destroyDataImportTestApp } from './data-import-test-app';

jest.setTimeout(90_000);

describe('Data import (Excel) e2e', () => {
  let ctx: LedgerTestContext;
  const planIds: string[] = [];

  beforeAll(async () => {
    ctx = await createDataImportTestApp();
  });
  afterAll(async () => {
    if (ctx && planIds.length) {
      await ctx.db.pool.query('delete from billing.subscriptions where plan_id = any($1)', [planIds]);
      await ctx.db.pool.query('delete from billing.plans where id = any($1)', [planIds]);
    }
    await destroyDataImportTestApp(ctx);
  });

  const newCompany = async (name = 'Импорт ХХК') => {
    const id = await createCompany(ctx, { startYear: 2026, fiscalYearStartMonth: 1, name });
    return { id, api: client(ctx, id) };
  };
  const count = async (companyId: string, table: string) =>
    ctx.db.withTenant(companyId, async (tx) => {
      const r = await tx.execute(sql.raw(`select count(*)::int as n from ${table} where company_id = '${companyId}'`));
      return (r.rows[0] as { n: number }).n;
    });
  const imp = (api: Client, kind: string, body: object, dryRun: boolean) => api.post(`/import/${kind}?dryRun=${dryRun}`, body);

  // ------------------------------------------------------------------ partners
  describe('partners', () => {
    let co: { id: string; api: Client };
    beforeAll(async () => {
      co = await newCompany();
    });

    it('envelope: rows 1..5000 and explicit dryRun', async () => {
      await imp(co.api, 'partners', { rows: [] }, true).expect(400);
      await imp(co.api, 'partners', {}, true).expect(400);
      await co.api.post('/import/partners', { rows: [{ name: 'Аргамж' }] }).expect(400);
      await client(ctx, co.id, 'viewer').post('/import/partners?dryRun=true', { rows: [{ name: 'Аргамж' }] }).expect(403);
    });

    it('dryRun creates nothing; real run creates all with generated codes', async () => {
      const rows = [
        { name: 'Алтан ХХК', registrationNumber: '1234567', isVatPayer: true, bankAccount: '5000123456' },
        { name: 'Бат Болд', type: 'individual', registrationNumber: 'УБ12345678', phone: '99112233' },
        { name: 'Регистргүй ХХК', registrationNumber: '  ' },
      ];
      const dry = (await imp(co.api, 'partners', { rows }, true).expect(200)).body;
      expect(dry).toEqual({ kind: 'partners', dryRun: true, total: 3, created: 0, errors: [], totals: null });
      expect(await count(co.id, 'partners.partners')).toBe(0);

      const res = (await imp(co.api, 'partners', { rows }, false).expect(200)).body;
      expect(res).toEqual({ kind: 'partners', dryRun: false, total: 3, created: 3, errors: [], totals: null });
      const list = (await co.api.get('/partners?pageSize=50').expect(200)).body.items as { code: string; name: string; registrationNumber: string | null }[];
      expect(list.map((p) => p.code).sort()).toEqual(['Х-00001', 'Х-00002', 'Х-00003']);
      expect(list.find((p) => p.name === 'Регистргүй ХХК')!.registrationNumber).toBeNull();
    });

    it('one bad row fails everything: 400 with DataImportResult body, nothing written', async () => {
      const before = await count(co.id, 'partners.partners');
      const rows = [{ name: 'Сайн ХХК', registrationNumber: '7654321' }, { name: 'x' }, { name: 'Буруу регистр', registrationNumber: 'ABC' }, 'oops'];
      const res = await imp(co.api, 'partners', { rows }, false).expect(400);
      expect(Object.keys(res.body).sort()).toEqual(['created', 'dryRun', 'errors', 'kind', 'total', 'totals']); // body = DataImportResult (statusCode/message-гүй)
      expect(res.body).toMatchObject({ kind: 'partners', dryRun: false, total: 4, created: 0, totals: null });
      expect(res.body.errors.map((e: { row: number }) => e.row)).toEqual(expect.arrayContaining([2, 3, 4]));
      expect(res.body.errors.some((e: { row: number; field: string | null }) => e.row === 2 && e.field === 'name')).toBe(true);
      expect(res.body.errors.some((e: { row: number; field: string | null }) => e.row === 3 && e.field === 'registrationNumber')).toBe(true);
      expect(res.body.errors.some((e: { row: number; field: string | null }) => e.row === 4 && e.field === null)).toBe(true);
      expect(res.body.errors.every((e: { row: number }) => e.row !== 1)).toBe(true);
      expect(await count(co.id, 'partners.partners')).toBe(before);
      // dryRun: 200 with the same errors, created 0
      const dry = (await imp(co.api, 'partners', { rows }, true).expect(200)).body;
      expect(dry.errors).toEqual(res.body.errors);
      expect(dry.created).toBe(0);
    });

    it('duplicates: in file and against existing regno', async () => {
      const rows = [
        { name: 'Шинэ ХХК', registrationNumber: '1111111' },
        { name: 'Давхар ХХК', registrationNumber: '1111111' },
        { name: 'Одоо байгаа', registrationNumber: '1234567' },
      ];
      const res = await imp(co.api, 'partners', { rows }, false).expect(400);
      const byRow = (n: number) => res.body.errors.filter((e: { row: number }) => e.row === n);
      expect(byRow(1)).toHaveLength(0);
      expect(byRow(2)[0]).toMatchObject({ field: 'registrationNumber' });
      expect(byRow(2)[0].message).toContain('мөр 1');
      expect(byRow(3)[0]).toMatchObject({ field: 'registrationNumber' });
      expect(await count(co.id, 'partners.partners')).toBe(3);
    });
  });

  // ------------------------------------------------------------------ items
  describe('items', () => {
    let co: { id: string; api: Client };
    beforeAll(async () => {
      co = await newCompany();
    });

    it('happy path, dryRun, defaults and account by code', async () => {
      const rows = [
        { code: 'B-1', name: 'Талх', unit: 'ш', salesPrice: '1500.50', inventoryAccountCode: '1504' },
        { code: 'B-2', name: 'Үйлчилгээ', unit: 'цаг', type: 'material', barcode: '  ' },
      ];
      const dry = (await imp(co.api, 'items', { rows }, true).expect(200)).body;
      expect(dry).toMatchObject({ created: 0, errors: [], total: 2, dryRun: true });
      expect(await count(co.id, 'inventory.items')).toBe(0);
      const res = (await imp(co.api, 'items', { rows }, false).expect(200)).body;
      expect(res.created).toBe(2);
      const items = (await co.api.get('/inventory/items').expect(200)).body.items as { code: string; salesPrice: string | null; inventoryAccount: { code: string } | null; barcode: string | null; type: string }[];
      expect(items.find((i) => i.code === 'B-1')).toMatchObject({ salesPrice: '1500.50', inventoryAccount: { code: '1504' } });
      expect(items.find((i) => i.code === 'B-2')).toMatchObject({ barcode: null, inventoryAccount: null, type: 'material' });
    });

    it('bad row / unknown, group, wrong-type account codes / duplicates: 400, nothing written', async () => {
      const rows = [
        { code: 'N-1', name: 'Сайн', unit: 'ш' },
        { code: 'N-2', name: 'Тодорхойгүй данс', unit: 'ш', inventoryAccountCode: '9999' },
        { code: 'N-3', name: 'Бүлэг данс', unit: 'ш', inventoryAccountCode: '1500' },
        { code: 'N-4', name: 'Төрөл буруу', unit: 'ш', inventoryAccountCode: '3101' },
        { code: 'N-1', name: 'Файлд давхар', unit: 'ш' },
        { code: 'B-1', name: 'Одоо байгаа', unit: 'ш' },
        { code: 'N-7', name: 'Үнэ буруу', unit: 'ш', salesPrice: '12.345' },
      ];
      const res = await imp(co.api, 'items', { rows }, false).expect(400);
      const fields = (n: number) => res.body.errors.filter((e: { row: number }) => e.row === n).map((e: { field: string }) => e.field);
      expect(fields(1)).toEqual([]);
      expect(fields(2)).toEqual(['inventoryAccountCode']);
      expect(fields(3)).toEqual(['inventoryAccountCode']);
      expect(fields(4)).toEqual(['inventoryAccountCode']);
      expect(fields(5)).toEqual(['code']);
      expect(fields(6)).toEqual(['code']);
      expect(fields(7)).toEqual(['salesPrice']);
      expect(res.body.created).toBe(0);
      expect(await count(co.id, 'inventory.items')).toBe(2);
    });

    it('module not in plan -> 403 for items only; other kinds unaffected', async () => {
      const r = await ctx.db.pool.query(
        `insert into billing.plans (code, name, monthly_price, yearly_price, modules) values ('di_starter', 'di_starter', 0, 0, $1) returning id`,
        [['ledger', 'treasury', 'partners', 'payroll', 'fixed_assets']],
      );
      planIds.push(r.rows[0].id);
      const own = await newCompany('Багц ХХК');
      await ctx.db.pool.query(
        `insert into billing.subscriptions (company_id, plan_id, status, current_period_end) values ($1, $2, 'active', now() + interval '30 days')`,
        [own.id, r.rows[0].id],
      );
      const res = await imp(own.api, 'items', { rows: [{ code: 'X', name: 'X', unit: 'ш' }] }, false).expect(403);
      expect(res.body.error).toBe(MODULE_NOT_IN_PLAN);
      await imp(own.api, 'items', { rows: [{ code: 'X', name: 'X', unit: 'ш' }] }, true).expect(403);
      expect(await count(own.id, 'inventory.items')).toBe(0);
      await imp(own.api, 'partners', { rows: [{ name: 'Багцтай ХХК' }] }, false).expect(200);
      await imp(own.api, 'employees', { rows: [{ code: 'E1', lastName: 'А', firstName: 'Б', registrationNumber: 'УБ12345678', hireDate: '2026-01-01', baseSalary: '1000000' }] }, false).expect(200);
    });
  });

  // ------------------------------------------------------------------ employees
  describe('employees', () => {
    let co: { id: string; api: Client };
    beforeAll(async () => {
      co = await newCompany();
    });
    const emp = (over: Record<string, unknown> = {}) => ({
      code: 'E-1',
      lastName: 'Бат',
      firstName: 'Болд',
      registrationNumber: 'уб12345678',
      hireDate: '2026-01-15',
      baseSalary: '1500000.00',
      ...over,
    });

    it('happy path: find-or-create branch/department, defaults, dryRun creates nothing', async () => {
      const rows = [
        emp({ branchName: 'Төв салбар', departmentName: 'Санхүү', position: 'Нягтлан' }),
        emp({ code: 'E-2', registrationNumber: 'УБ87654321', branchName: ' төв салбар ', departmentName: 'Борлуулалт', insuredTypeCode: '01001' }),
      ];
      const dry = (await imp(co.api, 'employees', { rows }, true).expect(200)).body;
      expect(dry).toMatchObject({ created: 0, errors: [], total: 2 });
      expect(await count(co.id, 'payroll.employees')).toBe(0);
      expect(await count(co.id, 'payroll.org_units')).toBe(0);

      expect((await imp(co.api, 'employees', { rows }, false).expect(200)).body.created).toBe(2);
      expect(await count(co.id, 'payroll.org_units')).toBe(3); // 1 салбар (дахин үүсгээгүй) + 2 хэлтэс
      const list = (await co.api.get('/payroll/employees?pageSize=50').expect(200)).body.items as { code: string; registrationNumber: string; branch: { name: string } | null; baseSalary: string; residency: string }[];
      expect(list).toHaveLength(2);
      expect(list[0]).toMatchObject({ code: 'E-1', registrationNumber: 'УБ12345678', branch: { name: 'Төв салбар' }, baseSalary: '1500000.00', residency: 'resident' });
      expect(list[1].branch).toMatchObject({ name: 'Төв салбар' });
    });

    it('bad rows, unknown insured type, duplicates: 400 and nothing written (no org units either)', async () => {
      const units = await count(co.id, 'payroll.org_units');
      const rows = [
        emp({ code: 'E-9', registrationNumber: 'УБ11111111', branchName: 'Шинэ салбар' }),
        emp({ code: 'E-10', registrationNumber: 'УБ22222222', insuredTypeCode: '99999' }),
        emp({ code: 'E-1', registrationNumber: 'УБ33333333' }),
        emp({ code: 'E-11', registrationNumber: 'УБ87654321' }),
        emp({ code: 'E-12', registrationNumber: 'буруу' }),
        emp({ code: 'E-9', registrationNumber: 'УБ44444444' }),
        emp({ code: 'E-13', registrationNumber: 'УБ11111111' }),
        emp({ code: 'E-14', registrationNumber: 'УБ55555555', baseSalary: '12.5.0' }),
      ];
      const res = await imp(co.api, 'employees', { rows }, false).expect(400);
      const f = (n: number) => res.body.errors.filter((e: { row: number }) => e.row === n).map((e: { field: string }) => e.field);
      expect(f(1)).toEqual([]);
      expect(f(2)).toEqual(['insuredTypeCode']);
      expect(f(3)).toEqual(['code']);
      expect(f(4)).toEqual(['registrationNumber']);
      expect(f(5)).toEqual(['registrationNumber']);
      expect(f(6)).toEqual(['code']);
      expect(f(7)).toEqual(['registrationNumber']);
      expect(f(8)).toEqual(['baseSalary']);
      expect(await count(co.id, 'payroll.employees')).toBe(2);
      expect(await count(co.id, 'payroll.org_units')).toBe(units);
    });
  });

  // ------------------------------------------------------------------ fixed assets
  describe('fixed_assets', () => {
    let co: { id: string; api: Client };
    beforeAll(async () => {
      co = await newCompany();
    });
    const fa = (over: Record<string, unknown> = {}) => ({
      code: 'FA-1',
      name: 'Зөөврийн компьютер',
      categoryCode: '2105',
      acquisitionDate: '2025-10-01',
      inServiceDate: '2025-10-01',
      cost: '1200.00',
      ...over,
    });

    it('happy path: draft assets with category defaults; dryRun creates nothing', async () => {
      const rows = [fa(), fa({ code: 'FA-2', usefulLifeMonths: 60, openingAccumulatedDepreciation: '100.00', openingPeriod: '2025-12', method: 'declining_balance' })];
      const dry = (await imp(co.api, 'fixed_assets', { rows }, true).expect(200)).body;
      expect(dry).toMatchObject({ created: 0, errors: [], total: 2 });
      expect(await count(co.id, 'fixed_assets.assets')).toBe(0);
      expect((await imp(co.api, 'fixed_assets', { rows }, false).expect(200)).body.created).toBe(2);
      const list = (await co.api.get('/fixed-assets/assets?pageSize=50').expect(200)).body.items as { code: string; status: string; usefulLifeMonths: number; taxUsefulLifeMonths: number; method: string; openingAccumulatedDepreciation: string }[];
      expect(list.map((a) => a.status)).toEqual(['draft', 'draft']);
      expect(list[0]).toMatchObject({ usefulLifeMonths: 36, taxUsefulLifeMonths: 24, method: 'straight_line' });
      expect(list[1]).toMatchObject({ usefulLifeMonths: 60, method: 'declining_balance', openingAccumulatedDepreciation: '100.00' });
    });

    it('unknown category, duplicates, cross-field rule: 400, nothing written', async () => {
      const rows = [
        fa({ code: 'FA-3' }),
        fa({ code: 'FA-4', categoryCode: 'ZZZ' }),
        fa({ code: 'FA-3' }),
        fa({ code: 'FA-1' }),
        fa({ code: 'FA-5', inServiceDate: '2025-01-01' }),
        fa({ code: 'FA-6', salvageValue: '1200.00' }),
      ];
      const res = await imp(co.api, 'fixed_assets', { rows }, false).expect(400);
      const f = (n: number) => res.body.errors.filter((e: { row: number }) => e.row === n).map((e: { field: string }) => e.field);
      expect(f(1)).toEqual([]);
      expect(f(2)).toEqual(['categoryCode']);
      expect(f(3)).toEqual(['code']);
      expect(f(4)).toEqual(['code']);
      expect(f(5)).toEqual(['inServiceDate']);
      expect(f(6)).toEqual(['salvageValue']);
      expect(await count(co.id, 'fixed_assets.assets')).toBe(2);
    });
  });

  // ------------------------------------------------------------------ opening balances
  describe('opening_balances', () => {
    let co: { id: string; api: Client };
    let partnerId: string;
    beforeAll(async () => {
      co = await newCompany();
      partnerId = await createPartner(ctx, co.id, { name: 'Харилцагч ХХК', registrationNumber: '5555555' });
    });
    const entries = async () =>
      (
        await ctx.db.withTenant(co.id, (tx) =>
          tx.execute(sql`select count(*) filter (where status = 'posted' and reversal_of_id is null)::int as active, count(*)::int as total from ledger.journal_entries where company_id = ${co.id} and source = 'opening'`),
        )
      ).rows[0] as { active: number; total: number };
    const activeLines = async () =>
      (
        await ctx.db.withTenant(co.id, (tx) =>
          tx.execute(sql`select a.code, l.debit::text as debit, l.credit::text as credit, l.partner_id from ledger.journal_lines l join ledger.journal_entries e on e.id = l.entry_id join ledger.accounts a on a.id = l.account_id where e.company_id = ${co.id} and e.source = 'opening' and e.status = 'posted' and e.reversal_of_id is null order by a.code`),
        )
      ).rows as { code: string; debit: string; credit: string; partner_id: string | null }[];

    it('role: accountant gets 403', async () => {
      await client(ctx, co.id, 'accountant').post('/import/opening_balances?dryRun=true', { rows: [{ accountCode: '1101', debit: '1.00' }] }).expect(403);
    });

    it('imbalance / unknown / group / inactive-partner rows: 400 with totals, nothing written', async () => {
      const rows = [
        { accountCode: '1101', debit: '1000.00' },
        { accountCode: '9999', credit: '10.00' },
        { accountCode: '1500', credit: '10.00' },
        { accountCode: '3101', partner: 'нет', credit: '5.00' },
        { accountCode: '3101', debit: '1.00', credit: '2.00' },
      ];
      const res = await imp(co.api, 'opening_balances', { rows }, false).expect(400);
      const f = (n: number) => res.body.errors.filter((e: { row: number }) => e.row === n).map((e: { field: string | null }) => e.field);
      expect(f(1)).toEqual([]);
      expect(f(2)).toEqual(['accountCode']);
      expect(f(3)).toEqual(['accountCode']);
      expect(f(4)).toEqual(['partner']);
      expect(f(5)).toEqual([null]);
      expect(res.body.totals).toEqual({ debit: '1001.00', credit: '27.00' });
      expect(await entries()).toEqual({ active: 0, total: 0 });

      // зөвхөн Дт ≠ Кт: файлын түвшний алдаа (row 0)
      const unbalanced = await imp(co.api, 'opening_balances', { rows: [{ accountCode: '1101', debit: '1000.00' }, { accountCode: '3101', credit: '900.00' }] }, true).expect(200);
      expect(unbalanced.body.errors).toHaveLength(1);
      expect(unbalanced.body.errors[0]).toMatchObject({ row: 0, field: null });
      expect(unbalanced.body.totals).toEqual({ debit: '1000.00', credit: '900.00' });
    });

    it('dryRun validates period/date but writes nothing', async () => {
      const rows = [{ accountCode: '1101', debit: '500.00' }, { accountCode: '3101', credit: '500.00' }];
      const dry = (await imp(co.api, 'opening_balances', { rows }, true).expect(200)).body;
      expect(dry).toMatchObject({ kind: 'opening_balances', dryRun: true, total: 2, created: 0, errors: [], totals: { debit: '500.00', credit: '500.00' } });
      expect(await entries()).toEqual({ active: 0, total: 0 });
      // огноонд тохирох үе бүртгэгдээгүй -> dryRun ч алдаа
      const badDate = (await imp(co.api, 'opening_balances', { date: '2010-01-01', rows }, true).expect(200)).body;
      expect(badDate.errors).toHaveLength(1);
      expect(badDate.errors[0].row).toBe(0);
      await imp(co.api, 'opening_balances', { date: '2010-01-01', rows }, false).expect(400);
      expect(await entries()).toEqual({ active: 0, total: 0 });
    });

    it('happy path (partner by regno and by code), then replace', async () => {
      const code = (await ctx.db.withTenant(co.id, (tx) => tx.execute(sql`select code from partners.partners where id = ${partnerId}`))).rows[0] as { code: string };
      const rows = [
        { accountCode: '1101', debit: '1000.50' },
        { accountCode: '3101', partner: '5555555', credit: '400.25' },
        { accountCode: '3101', partner: code.code, credit: '600.25' },
        { accountCode: '1101', debit: '0.00', credit: '0.00' },
      ];
      const res = (await imp(co.api, 'opening_balances', { date: '2026-01-01', rows }, false).expect(200)).body;
      expect(res).toEqual({ kind: 'opening_balances', dryRun: false, total: 4, created: 3, errors: [], totals: { debit: '1000.50', credit: '1000.50' } });
      expect(await entries()).toEqual({ active: 1, total: 1 });
      const lines = await activeLines();
      expect(lines.map((l) => [l.code, l.debit, l.credit, l.partner_id])).toEqual([
        ['1101', '1000.50', '0.00', null],
        ['3101', '0.00', '400.25', partnerId],
        ['3101', '0.00', '600.25', partnerId],
      ]);
      const got = (await co.api.get('/statements/opening-balances').expect(200)).body;
      expect(got.totalDebit).toBe('1000.50');

      // replace
      await imp(co.api, 'opening_balances', { rows: [{ accountCode: '1101', debit: '70.00' }, { accountCode: '3101', credit: '70.00' }] }, false).expect(200);
      expect(await entries()).toEqual({ active: 1, total: 3 });
      expect((await activeLines()).map((l) => l.debit)).toEqual(['70.00', '0.00']);
    });
  });
});
