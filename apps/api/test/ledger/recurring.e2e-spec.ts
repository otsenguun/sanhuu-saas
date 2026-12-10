import { randomUUID } from 'node:crypto';
import { ArapModule } from '../../src/modules/arap/arap.module';
import { EntitlementModule } from '../../src/modules/billing/entitlement.service';
import { DashboardModule } from '../../src/modules/dashboard/dashboard.module';
import {
  accountIds,
  type Client,
  client,
  createCompany,
  createLedgerTestApp,
  destroyLedgerTestApp,
  type LedgerTestContext,
  line,
} from './ledger-test-app';

jest.setTimeout(90_000);

interface Template {
  id: string;
  nextDate: string | null;
  lastGeneratedDate: string | null;
  generatedCount: number;
  amount: string;
  description: string;
}
interface GenResult {
  created: { recurringEntryId: string; occurrenceDate: string; journalEntryId: string; number: string | null; status: string }[];
  errors: { recurringEntryId: string; occurrenceDate: string; message: string }[];
}

describe('Ledger: recurring entries (e2e)', () => {
  let ctx: LedgerTestContext;

  beforeAll(async () => {
    ctx = await createLedgerTestApp({ imports: [ArapModule, EntitlementModule, DashboardModule] });
  });
  afterAll(() => destroyLedgerTestApp(ctx));

  /** Шинэ компани: касс (1101) / хувьцаат капитал (5101) */
  const setup = async () => {
    const id = await createCompany(ctx, { startYear: 2027, fiscalYearStartMonth: 1 });
    const api = client(ctx, id);
    const a = await accountIds(api);
    const body = (over: Record<string, unknown> = {}) => ({
      name: 'Түрээс',
      description: 'Түрээс {period}',
      frequency: 'monthly',
      dayOfMonth: 10,
      startDate: '2027-01-01',
      autoPost: false,
      lines: [line(a('1101'), '100.00', '0', 'Мөр {year}/{month}'), line(a('5101'), '0', '100.00')],
      ...over,
    });
    const create = async (over: Record<string, unknown> = {}) => (await api.post('/ledger/recurring-entries', body(over)).expect(201)).body as Template;
    const generate = async (asOf: string, ids?: string[]) =>
      (await api.post('/ledger/recurring-entries/generate', { asOf, ...(ids ? { ids } : {}) }).expect(200)).body as GenResult;
    return { id, api, a, body, create, generate };
  };

  it('creates a template with computed nextDate and validates input', async () => {
    const { api, a, body, create } = await setup();
    const t = await create({ startDate: '2027-01-20', dayOfMonth: 5, reference: ' REF-1 ' });
    expect(t).toMatchObject({ nextDate: '2027-02-05', lastGeneratedDate: null, generatedCount: 0, amount: '100.00', isActive: true });
    const detail = (await api.get(`/ledger/recurring-entries/${t.id}`).expect(200)).body;
    expect(detail).toMatchObject({ reference: 'REF-1', generated: [] });
    expect(detail.lines).toHaveLength(2);
    expect(detail.lines[0]).toMatchObject({ accountCode: '1101', debit: '100.00', description: 'Мөр {year}/{month}' });

    // Дт ≠ Кт -> 400 (zod)
    await api.post('/ledger/recurring-entries', body({ lines: [line(a('1101'), '100.00', '0'), line(a('5101'), '0', '90.00')] })).expect(400);
    // endDate < startDate
    await api.post('/ledger/recurring-entries', body({ endDate: '2026-12-31' })).expect(400);
    // 2027-02-30 бодит огноо биш
    await api.post('/ledger/recurring-entries', body({ startDate: '2027-02-30' })).expect(400);

    // Идэвхгүй данс, бүлэг данс, байхгүй харилцагч -> 400
    const acc = (await api.post('/ledger/accounts', { code: '1112', name: 'Хаагдах', type: 'asset', parentId: a('1100') }).expect(201)).body;
    await api.patch(`/ledger/accounts/${acc.id}`, { isActive: false }).expect(200);
    const inactive = await api.post('/ledger/recurring-entries', body({ lines: [line(acc.id, '5', '0'), line(a('5101'), '0', '5')] })).expect(400);
    expect(JSON.stringify(inactive.body.message)).toContain('идэвхгүй');
    const group = await api.post('/ledger/recurring-entries', body({ lines: [line(a('1100'), '5', '0'), line(a('5101'), '0', '5')] })).expect(400);
    expect(JSON.stringify(group.body.message)).toContain('бүлэг данс');
    await api
      .post('/ledger/recurring-entries', body({ lines: [line(a('1101'), '5', '0', undefined, randomUUID()), line(a('5101'), '0', '5')] }))
      .expect(400);

    // list: нэрээр эрэмбэлсэн, идэвхгүйг нуун харуулна
    await create({ name: 'А загвар', isActive: false });
    const list = (await api.get('/ledger/recurring-entries').expect(200)).body as { name: string }[];
    expect(list.map((x) => x.name)).toEqual(['Түрээс']);
    const all = (await api.get('/ledger/recurring-entries?includeInactive=true').expect(200)).body as { name: string }[];
    expect(all.map((x) => x.name)).toEqual(['А загвар', 'Түрээс']);
  });

  it('lists due occurrences up to asOf with placeholders, active templates only', async () => {
    const { api, create } = await setup();
    const t = await create({ startDate: '2027-01-01', dayOfMonth: 31 });
    await create({ name: 'Идэвхгүй', isActive: false });
    const due = (await api.get('/ledger/recurring-entries/due?asOf=2027-03-31').expect(200)).body as {
      recurringEntryId: string;
      occurrenceDate: string;
      amount: string;
      description: string;
      autoPost: boolean;
    }[];
    expect(due.map((d) => d.occurrenceDate)).toEqual(['2027-01-31', '2027-02-28', '2027-03-31']);
    expect(due[1]).toMatchObject({ recurringEntryId: t.id, amount: '100.00', description: 'Түрээс 2027-02', autoPost: false });
    expect((await api.get('/ledger/recurring-entries/due?asOf=2027-01-30').expect(200)).body).toEqual([]);
    await api.get('/ledger/recurring-entries/due?asOf=bad').expect(400);
    await api.get('/ledger/recurring-entries/due').expect(200); // asOf өгөөгүй -> өнөөдөр
  });

  it('generates a draft and a posted entry with numbering and placeholders', async () => {
    const { api, create, generate } = await setup();
    const draftT = await create({ name: 'Ноорог', reference: 'R-1' });
    const postedT = await create({ name: 'Батлах', autoPost: true, dayOfMonth: 20, description: 'Цалин {year}-{month}' });

    const r = await generate('2027-02-28');
    expect(r.errors).toEqual([]);
    expect(r.created.map((c) => [c.recurringEntryId === draftT.id ? 'draft' : 'posted', c.occurrenceDate, c.status])).toEqual(
      expect.arrayContaining([
        ['draft', '2027-01-10', 'draft'],
        ['draft', '2027-02-10', 'draft'],
        ['posted', '2027-01-20', 'posted'],
        ['posted', '2027-02-20', 'posted'],
      ]),
    );
    expect(r.created).toHaveLength(4);

    const posted = r.created.filter((c) => c.recurringEntryId === postedT.id);
    expect(posted.map((c) => c.number)).toEqual(['ЖБ-2027-000001', 'ЖБ-2027-000002']);
    const p1 = (await api.get(`/ledger/journal-entries/${posted[0].journalEntryId}`).expect(200)).body;
    expect(p1).toMatchObject({ status: 'posted', source: 'manual', date: '2027-01-20', description: 'Цалин 2027-01', totalDebit: '100.00' });
    expect(p1.lines[0].description).toBe('Мөр 2027/01');

    const drafts = r.created.filter((c) => c.recurringEntryId === draftT.id);
    expect(drafts.every((d) => d.number === null)).toBe(true);
    const d1 = (await api.get(`/ledger/journal-entries/${drafts[0].journalEntryId}`).expect(200)).body;
    expect(d1).toMatchObject({ status: 'draft', source: 'manual', number: null, reference: 'R-1', description: 'Түрээс 2027-01' });
    // Ноорог энгийн гар бичилт шиг батлагдана
    const posting = await api.post(`/ledger/journal-entries/${drafts[0].journalEntryId}/post`).expect(200);
    expect(posting.body.number).toBe('ЖБ-2027-000003');

    const detail = (await api.get(`/ledger/recurring-entries/${draftT.id}`).expect(200)).body;
    expect(detail).toMatchObject({ generatedCount: 2, lastGeneratedDate: '2027-02-10', nextDate: '2027-03-10' });
    expect(detail.generated.map((g: { occurrenceDate: string; status: string }) => [g.occurrenceDate, g.status])).toEqual([
      ['2027-02-10', 'draft'],
      ['2027-01-10', 'posted'],
    ]);

    // ids шүүлтүүр
    const only = await generate('2027-03-31', [draftT.id]);
    expect(only.created.map((c) => c.occurrenceDate)).toEqual(['2027-03-10']);
  });

  it('a second generate creates nothing and concurrent calls create each occurrence once', async () => {
    const { api, create, generate } = await setup();
    const t = await create({ autoPost: true });
    const first = await generate('2027-03-31');
    expect(first.created).toHaveLength(3);
    const second = await generate('2027-03-31');
    expect(second).toEqual({ created: [], errors: [] });
    expect((await api.get('/ledger/recurring-entries/due?asOf=2027-03-31').expect(200)).body).toEqual([]);

    const [x, y] = await Promise.all([generate('2027-05-31'), generate('2027-05-31')]);
    expect(x.created.length + y.created.length).toBe(2);
    expect(x.errors).toEqual([]);
    expect(y.errors).toEqual([]);
    const detail = (await api.get(`/ledger/recurring-entries/${t.id}`).expect(200)).body;
    expect(detail.generatedCount).toBe(5);
    const numbers = (detail.generated as { number: string }[]).map((g) => g.number).sort();
    expect(numbers).toEqual(['ЖБ-2027-000001', 'ЖБ-2027-000002', 'ЖБ-2027-000003', 'ЖБ-2027-000004', 'ЖБ-2027-000005']);
  });

  it('closed period: records the error, skips later occurrences of that template, others continue', async () => {
    const { api, create, generate } = await setup();
    const x = await create({ name: 'X', autoPost: true });
    const y = await create({ name: 'Y', autoPost: true, startDate: '2027-04-01', dayOfMonth: 5 });
    const periods = (await api.get('/ledger/periods?year=2027').expect(200)).body as { id: string; month: number }[];
    const march = periods.find((p) => p.month === 3)!;
    await api.post(`/ledger/periods/${march.id}/close`).expect(200);

    const r = await generate('2027-04-30');
    expect(r.created.filter((c) => c.recurringEntryId === x.id).map((c) => c.occurrenceDate)).toEqual(['2027-01-10', '2027-02-10']);
    expect(r.created.filter((c) => c.recurringEntryId === y.id).map((c) => c.occurrenceDate)).toEqual(['2027-04-05']);
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0]).toMatchObject({ recurringEntryId: x.id, occurrenceDate: '2027-03-10' });
    expect(r.errors[0].message).toContain('хаагдсан');

    const xDetail = (await api.get(`/ledger/recurring-entries/${x.id}`).expect(200)).body;
    expect(xDetail).toMatchObject({ lastGeneratedDate: '2027-02-10', nextDate: '2027-03-10', generatedCount: 2 });

    // Үеийг нээсний дараа дарааллаар үргэлжилнэ
    await api.post(`/ledger/periods/${march.id}/reopen`).expect(200);
    const again = await generate('2027-04-30');
    expect(again.errors).toEqual([]);
    expect(again.created.map((c) => c.occurrenceDate)).toEqual(['2027-03-10', '2027-04-10']);
  });

  it('deletes only templates without generated entries; deleting a draft keeps the occurrence generated', async () => {
    const { api, create, generate } = await setup();
    const fresh = await create({ name: 'Шинэ' });
    await api.del(`/ledger/recurring-entries/${fresh.id}`).expect(204);
    await api.get(`/ledger/recurring-entries/${fresh.id}`).expect(404);

    const used = await create({ name: 'Ашигласан' });
    const r = await generate('2027-01-31');
    expect(r.created).toHaveLength(1);
    const res = await api.del(`/ledger/recurring-entries/${used.id}`).expect(409);
    expect(JSON.stringify(res.body.message)).toContain('идэвхгүй болгоно уу');

    await api.del(`/ledger/journal-entries/${r.created[0].journalEntryId}`).expect(204);
    const detail = (await api.get(`/ledger/recurring-entries/${used.id}`).expect(200)).body;
    expect(detail.generated).toEqual([expect.objectContaining({ occurrenceDate: '2027-01-10', journalEntryId: null, number: null, status: null })]);
    expect(await generate('2027-01-31')).toEqual({ created: [], errors: [] });
  });

  it('update recomputes nextDate after lastGeneratedDate without regenerating', async () => {
    const { api, body, create, generate } = await setup();
    const t = await create();
    await generate('2027-01-31');
    const upd1 = (await api.put(`/ledger/recurring-entries/${t.id}`, body({ dayOfMonth: 20 })).expect(200)).body as Template;
    // Нэг сард хоёр бичилт үүсэхгүй: 1-р сарын 10 үүссэн тул өдрийг 20 болгосон ч дараагийнх нь 2-р сарын 20
    expect(upd1).toMatchObject({ nextDate: '2027-02-20', lastGeneratedDate: '2027-01-10', generatedCount: 1 });

    // startDate-ийг эрт болгосон ч үүссэн огноог дахин үүсгэхгүй
    const upd2 = (await api.put(`/ledger/recurring-entries/${t.id}`, body({ dayOfMonth: 5, startDate: '2026-11-01' })).expect(200)).body as Template;
    expect(upd2.nextDate).toBe('2027-02-05');
    const r = await generate('2027-02-28');
    expect(r.created.map((c) => c.occurrenceDate)).toEqual(['2027-02-05']);

    // endDate-ээр дуусгавар болно
    const upd3 = (await api.put(`/ledger/recurring-entries/${t.id}`, body({ dayOfMonth: 5, startDate: '2026-11-01', endDate: '2027-02-28' })).expect(200)).body as Template;
    expect(upd3.nextDate).toBeNull();
    // Идэвхгүй загвар generate-д орохгүй
    await api.put(`/ledger/recurring-entries/${t.id}`, body({ isActive: false })).expect(200);
    expect(await generate('2028-12-31')).toEqual({ created: [], errors: [] });
    await api.put(`/ledger/recurring-entries/${randomUUID()}`, body()).expect(404);
  });

  it('forbids writes for viewers but allows reads', async () => {
    const { id, body, create } = await setup();
    const t = await create();
    const v = client(ctx, id, 'viewer');
    await v.get('/ledger/recurring-entries').expect(200);
    await v.get(`/ledger/recurring-entries/${t.id}`).expect(200);
    await v.get('/ledger/recurring-entries/due?asOf=2027-02-01').expect(200);
    await v.post('/ledger/recurring-entries', body()).expect(403);
    await v.put(`/ledger/recurring-entries/${t.id}`, body()).expect(403);
    await v.del(`/ledger/recurring-entries/${t.id}`).expect(403);
    await v.post('/ledger/recurring-entries/generate', { asOf: '2027-02-01' }).expect(403);
    const acc = client(ctx, id, 'accountant');
    await acc.post('/ledger/recurring-entries/generate', { asOf: '2027-02-01' }).expect(200);
  });

  it('isolates templates between companies', async () => {
    const s1 = await setup();
    const s2 = await setup();
    const t = await s1.create();
    await s2.api.get(`/ledger/recurring-entries/${t.id}`).expect(404);
    expect((await s2.api.get('/ledger/recurring-entries').expect(200)).body).toEqual([]);
  });

  it('dashboard counts not-yet-generated occurrences of active templates', async () => {
    const { api, create, generate } = await setup();
    const count = async (date: string) => (await api.get(`/dashboard?date=${date}`).expect(200)).body.tasks.dueRecurringEntries as number;
    expect(await count('2027-03-31')).toBe(0);
    await create({ startDate: '2027-01-01', dayOfMonth: 10 });
    await create({ name: 'Улирал', frequency: 'quarterly', startDate: '2027-01-01', dayOfMonth: 31 });
    await create({ name: 'Идэвхгүй', isActive: false });
    // monthly: 01-10, 02-10, 03-10; quarterly: 01-31, (04-30 хараахан биш)
    expect(await count('2027-03-31')).toBe(4);
    expect(await count('2027-04-30')).toBe(6);
    await generate('2027-02-28'); // monthly 2 + quarterly 1 үүсгэнэ
    expect(await count('2027-03-31')).toBe(1);
  });
});
