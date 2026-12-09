import { sql } from 'drizzle-orm';
import { TreasuryModule } from '../../src/modules/treasury/treasury.module';
import {
  accountIds,
  type Client,
  client,
  createCompany,
  createLedgerTestApp,
  createPartner,
  destroyLedgerTestApp,
  type LedgerTestContext,
} from '../ledger/ledger-test-app';

jest.setTimeout(60_000);

interface Acc {
  id: string;
  kind: 'cash' | 'bank';
}
interface Sugg {
  confidence: 'high' | 'medium' | 'none';
  partner: { id: string; matchedBy: string } | null;
  counterAccount: { code: string } | null;
  openItem: { lineId: string; remaining: string } | null;
  ruleId: string | null;
  templateId: string | null;
  reason: string;
}
interface Line {
  id: string;
  status: 'new' | 'posted' | 'ignored';
  description: string;
  cashDocument: { id: string; number: string | null; status: string } | null;
  suggestion: Sugg | null;
}

const PROFILE = {
  firstDataRow: 2,
  dateColumn: 0,
  dateFormat: 'yyyy-MM-dd',
  descriptionColumn: 1,
  amountMode: 'signed',
  amountColumn: 2,
  creditColumn: null,
  debitColumn: null,
  referenceColumn: null,
  counterpartyNameColumn: 3,
  counterpartyAccountColumn: 4,
  decimalSeparator: '.',
};

describe('Treasury: bank statement import & reconciliation (e2e)', () => {
  let ctx: LedgerTestContext;
  let companyA: string;
  let A: Client;
  let a: (code: string) => string;
  let bank: Acc;
  let cash: Acc;
  let p1: string;
  let p2: string;
  let p3: string;
  let feeTemplateId: string;
  let ruleId: string;
  let lines: Line[] = [];

  const fetchLines = async (qs = ''): Promise<Line[]> =>
    (await A.get(`/treasury/bank-statements/lines?cashBankAccountId=${bank.id}&pageSize=100${qs}`).expect(200)).body.items;
  const byDesc = (d: string) => lines.find((l) => l.description === d)!;
  const entry = async (desc: string, partnerId: string, amount: string) => {
    const e = (
      await A.post('/ledger/journal-entries', {
        date: '2026-02-10',
        description: desc,
        lines: [
          { accountId: a('1201'), debit: amount, credit: '0', partnerId },
          { accountId: a('5101'), debit: '0', credit: amount, partnerId: null },
        ],
      }).expect(201)
    ).body;
    await A.post(`/ledger/journal-entries/${e.id}/post`).expect(200);
  };
  const upload = (rows: object[]) =>
    A.post('/treasury/bank-statements/import', { cashBankAccountId: bank.id, fileName: 'x.csv', lines: rows });
  const row = (date: string, amount: string, description: string, counterpartyName: string | null, counterpartyAccount: string | null) => ({
    date,
    amount,
    description,
    counterpartyName,
    counterpartyAccount,
  });

  beforeAll(async () => {
    ctx = await createLedgerTestApp({ imports: [TreasuryModule] });
    companyA = await createCompany(ctx, { startYear: 2026, fiscalYearStartMonth: 1, name: 'Банк ХХК' });
    A = client(ctx, companyA);
    a = await accountIds(A);
    const accs = (await A.get('/treasury/accounts').expect(200)).body as Acc[];
    bank = accs.find((x) => x.kind === 'bank')!;
    cash = accs.find((x) => x.kind === 'cash')!;
    p1 = await createPartner(ctx, companyA, { name: 'Номин ХХК' });
    p2 = await createPartner(ctx, companyA, { name: 'Алтан Хөх ХХК', registrationNumber: '1234567' });
    p3 = await createPartner(ctx, companyA, { name: 'Эрдэнэ ХХК' });
    await ctx.db.withTenant(companyA, (tx) =>
      tx.execute(sql`update partners.partners set bank_accounts = array['5000123456'] where id = ${p1}`),
    );
    const tpls = (await A.get('/treasury/templates').expect(200)).body as { id: string; code: string }[];
    feeTemplateId = tpls.find((t) => t.code === 'ЗА02')!.id;
    await entry('Борлуулалт 1', p1, '1000000.00');
    await entry('Борлуулалт 2', p2, '300000.00');
  });

  afterAll(() => destroyLedgerTestApp(ctx));

  it('import profile round-trip', async () => {
    expect((await A.get(`/treasury/accounts/${bank.id}/import-profile`).expect(200)).body).toEqual({});
    await A.put(`/treasury/accounts/${bank.id}/import-profile`, PROFILE).expect(200);
    expect((await A.get(`/treasury/accounts/${bank.id}/import-profile`).expect(200)).body).toEqual(PROFILE);
    await A.put(`/treasury/accounts/${bank.id}/import-profile`, { ...PROFILE, amountColumn: null }).expect(400);
  });

  it('imports with duplicates and rejects cash account', async () => {
    const rows = [
      row('2026-03-01', '1000000', 'Төлбөр', 'Номин', '5000123456'),
      row('2026-03-02', '300000.00', 'Төлбөр 1234567 нэхэмжлэл', null, '9900112233'),
      row('2026-03-03', '50000', 'Эрдэнэ ХХК-ийн төлбөр', 'Эрдэнэ ХХК', null),
      row('2026-03-04', '-2500', 'Үйлчилгээний шимтгэл', null, null),
      row('2026-03-05', '70', 'Тодорхойгүй', null, null),
      row('2026-03-01', '1000000.00', 'Төлбөр', 'Номин', '5000123456'), // файл доторх давхардал
    ];
    const r1 = (await upload(rows).expect(201)).body;
    expect(r1).toMatchObject({ created: 5, duplicates: 1 });
    const r2 = (await upload(rows).expect(201)).body;
    expect(r2).toMatchObject({ created: 0, duplicates: 6 });
    const imps = (await A.get(`/treasury/bank-statements/imports?cashBankAccountId=${bank.id}`).expect(200)).body;
    expect(imps).toHaveLength(2);
    await A.post('/treasury/bank-statements/import', { cashBankAccountId: cash.id, fileName: 'c.csv', lines: [rows[0]] }).expect(400);
    lines = await fetchLines();
    expect(lines).toHaveLength(5);
  });

  it('computes suggestions', async () => {
    const rule = (
      await A.post('/treasury/bank-rules', { keyword: 'шимтгэл', direction: 'out', templateId: feeTemplateId }).expect(201)
    ).body;
    ruleId = rule.id;
    // чиглэл таарахгүй загвар → 400
    await A.post('/treasury/bank-rules', { keyword: 'орлого', direction: 'in', templateId: feeTemplateId }).expect(400);
    lines = await fetchLines();

    const l1 = byDesc('Төлбөр').suggestion!;
    expect(l1).toMatchObject({ confidence: 'high', partner: { id: p1, matchedBy: 'bank_account' } });
    expect(l1.counterAccount?.code).toBe('1201');
    expect(l1.openItem?.remaining).toBe('1000000.00');
    expect(l1.reason).toContain('5000123456');

    const l2 = byDesc('Төлбөр 1234567 нэхэмжлэл').suggestion!;
    expect(l2).toMatchObject({ confidence: 'high', partner: { id: p2, matchedBy: 'registration_number' } });
    expect(l2.openItem?.remaining).toBe('300000.00');

    const l3 = byDesc('Эрдэнэ ХХК-ийн төлбөр').suggestion!;
    expect(l3).toMatchObject({ confidence: 'medium', partner: { id: p3, matchedBy: 'name' }, openItem: null });
    expect(l3.counterAccount?.code).toBe('1201');

    const l4 = byDesc('Үйлчилгээний шимтгэл').suggestion!;
    expect(l4).toMatchObject({ confidence: 'high', ruleId, templateId: feeTemplateId });
    expect(l4.counterAccount?.code).toBe('3201');
    expect(l4.reason).toContain('шимтгэл');

    expect(byDesc('Тодорхойгүй').suggestion?.confidence).toBe('none');
  });

  it('rules CRUD', async () => {
    const list = (await A.get('/treasury/bank-rules').expect(200)).body;
    expect(list).toHaveLength(1);
    await A.put(`/treasury/bank-rules/${ruleId}`, { keyword: 'шимтгэл', direction: 'out', templateId: feeTemplateId, priority: 5 }).expect(200);
    await A.post('/treasury/bank-rules', { keyword: 'x1', counterAccountId: a('1101') }).expect(400); // касс данс
    await A.post('/treasury/bank-rules', { keyword: 'x2', counterAccountId: a('5101'), partnerId: '00000000-0000-4000-8000-000000000000' }).expect(400);
    const tmp = (await A.post('/treasury/bank-rules', { keyword: 'tmp', counterAccountId: a('5101') }).expect(201)).body;
    await A.del(`/treasury/bank-rules/${tmp.id}`).expect(204);
  });

  it('posts a line with settlement, learns partner account, 409 on repeat', async () => {
    const l = byDesc('Төлбөр');
    const s = l.suggestion!;
    const res = await A.post(`/treasury/bank-statements/lines/${l.id}/post`, {
      templateId: null,
      counterAccountId: s.counterAccount && a('1201'),
      partnerId: p1,
      description: 'Номин төлбөр',
      settleLineId: s.openItem!.lineId,
    }).expect(200);
    expect(res.body.status).toBe('posted');
    expect(res.body.cashDocument.status).toBe('posted');
    const item = (await A.get(`/arap/items/${s.openItem!.lineId}`).expect(200)).body;
    expect(item.remaining).toBe('0.00');
    await A.post(`/treasury/bank-statements/lines/${l.id}/post`, {
      counterAccountId: a('1201'),
      partnerId: p1,
      description: 'дахин',
    }).expect(409);
    // p2-ийн дансыг сурах: мөр 2-ыг гараар бүртгэж шалгана (доорх bulk-д)
  });

  it('ignore / restore', async () => {
    const l = byDesc('Тодорхойгүй');
    expect((await A.post(`/treasury/bank-statements/lines/${l.id}/ignore`).expect(200)).body.status).toBe('ignored');
    await A.post(`/treasury/bank-statements/lines/${l.id}/ignore`).expect(409);
    const r = (await A.post(`/treasury/bank-statements/lines/${l.id}/restore`).expect(200)).body;
    expect(r.status).toBe('new');
    await A.post(`/treasury/bank-statements/lines/${l.id}/restore`).expect(409);
  });

  it('bulk post only posts high-confidence lines; learns bank account', async () => {
    const targets = ['Төлбөр 1234567 нэхэмжлэл', 'Эрдэнэ ХХК-ийн төлбөр', 'Үйлчилгээний шимтгэл', 'Тодорхойгүй'].map((d) => byDesc(d).id);
    const r = (await A.post('/treasury/bank-statements/lines/post-suggested', { ids: targets }).expect(200)).body;
    expect(r.posted).toBe(2);
    expect(r.skipped).toHaveLength(2);
    const after = await fetchLines();
    const by = (d: string) => after.find((l) => l.description === d)!;
    expect(by('Төлбөр 1234567 нэхэмжлэл').status).toBe('posted');
    expect(by('Үйлчилгээний шимтгэл').status).toBe('posted');
    expect(by('Эрдэнэ ХХК-ийн төлбөр').status).toBe('new');
    const learned = await ctx.db.withTenant(companyA, (tx) =>
      tx.execute<{ bank_accounts: string[] }>(sql`select bank_accounts from partners.partners where id = ${p2}`),
    );
    expect(learned.rows[0].bank_accounts).toEqual(['9900112233']);
    const st = await ctx.db.withTenant(companyA, (tx) =>
      tx.execute<{ n: string }>(sql`select count(*) as n from arap.settlements where company_id = ${companyA}`),
    );
    expect(Number(st.rows[0].n)).toBe(2);
  });

  it('cancelled cash document → restore returns line to new', async () => {
    const fee = (await fetchLines('&status=posted')).find((l) => l.description === 'Үйлчилгээний шимтгэл')!;
    await A.post(`/treasury/bank-statements/lines/${fee.id}/restore`).expect(409);
    await A.post(`/treasury/documents/${fee.cashDocument!.id}/cancel`, { date: '2026-03-10' }).expect(200);
    const r = (await A.post(`/treasury/bank-statements/lines/${fee.id}/restore`).expect(200)).body;
    expect(r.status).toBe('new');
    expect(r.cashDocument).toBeNull();
  });
});
