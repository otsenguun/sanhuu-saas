import { sql } from 'drizzle-orm';
import { PartnersService } from '../../src/modules/partners/partners.service';
import {
  type Client,
  client,
  createCompany,
  createPartnersTestApp,
  destroyPartnersTestApp,
  type PageDto,
  type PartnerDto,
  type PartnersTestContext,
} from './partners-test-app';

jest.setTimeout(60_000);

describe('Partners: CRUD, numbering, validation, filters, isolation (e2e)', () => {
  let ctx: PartnersTestContext;
  let companyA: string;
  let companyB: string;
  let A: Client;
  let B: Client;

  const org = (name: string, registrationNumber?: string | null, extra: object = {}) => ({
    type: 'organization',
    name,
    ...(registrationNumber !== undefined ? { registrationNumber } : {}),
    ...extra,
  });
  const person = (name: string, registrationNumber?: string | null, extra: object = {}) => ({
    type: 'individual',
    name,
    ...(registrationNumber !== undefined ? { registrationNumber } : {}),
    ...extra,
  });
  const create = async (api: Client, body: object): Promise<PartnerDto> => {
    const res = await api.post('/partners', body);
    if (res.status !== 201) throw new Error(`create failed ${res.status}: ${JSON.stringify(res.body)}`);
    return res.body as PartnerDto;
  };
  const list = async (api: Client, query = ''): Promise<PageDto<PartnerDto>> =>
    (await api.get(`/partners${query}`).expect(200)).body as PageDto<PartnerDto>;
  const messageOf = (body: { message: string | string[] }) =>
    Array.isArray(body.message) ? body.message.join(' | ') : body.message;

  beforeAll(async () => {
    ctx = await createPartnersTestApp();
    companyA = await createCompany(ctx, 'Компани А');
    companyB = await createCompany(ctx, 'Компани Б');
    A = client(ctx, companyA);
    B = client(ctx, companyB);
  });

  afterAll(async () => {
    await destroyPartnersTestApp(ctx);
  });

  describe('environment', () => {
    it('runs as a non-superuser role without BYPASSRLS (RLS enforced)', async () => {
      const res = await ctx.db.db.execute(
        sql`select rolsuper, rolbypassrls from pg_roles where rolname = current_user`,
      );
      expect(res.rows[0]).toEqual({ rolsuper: false, rolbypassrls: false });
    });
  });

  describe('create + code sequence', () => {
    it('creates a partner with defaults and code Х-00001', async () => {
      const p = await create(A, org('  Алтан тэвш ХХК ', '1234567', { phone: ' 99112233 ', email: 'info@altan.mn' }));
      expect(p).toMatchObject({
        code: 'Х-00001',
        type: 'organization',
        name: 'Алтан тэвш ХХК',
        registrationNumber: '1234567',
        isVatPayer: false,
        isCustomer: true,
        isSupplier: false,
        phone: '99112233',
        email: 'info@altan.mn',
        address: null,
        note: null,
        isActive: true,
      });
      expect(new Date(p.createdAt).toString()).not.toBe('Invalid Date');
    });

    it('numbers gaplessly per company; failed creates do not consume numbers', async () => {
      const p2 = await create(A, person('Бат Дорж', 'уб99112233'));
      expect(p2.code).toBe('Х-00002');
      expect(p2.registrationNumber).toBe('УБ99112233');

      await A.post('/partners', org('Давхар', '1234567')).expect(409);
      await A.post('/partners', org('Буруу', '123')).expect(400);

      const p3 = await create(A, org('Гурав ХХК', null));
      expect(p3.code).toBe('Х-00003');
      expect(p3.registrationNumber).toBeNull();

      // Өөр компанид өөрийн тоолуур
      const b1 = await create(B, org('Б-гийн харилцагч', '1234567'));
      expect(b1.code).toBe('Х-00001');
    });

    it('stays gapless and unique under concurrent creates (FOR UPDATE)', async () => {
      const before = (await list(A, '?pageSize=200')).total;
      const results = await Promise.all(
        Array.from({ length: 8 }, (_, i) => create(A, person(`Зэрэг ${i}`, null, { isSupplier: true }))),
      );
      const codes = results.map((r) => r.code).sort();
      const expected = Array.from({ length: 8 }, (_, i) => `Х-${String(before + i + 1).padStart(5, '0')}`);
      expect(codes).toEqual(expected);
    });

    it('allows many partners without a registration number', async () => {
      await create(A, org('Регистргүй 1', null));
      await create(A, org('Регистргүй 2', ''));
      const regless = (await list(A, '?search=Регистргүй')).items;
      expect(regless.map((p) => p.registrationNumber)).toEqual([null, null]);
    });
  });

  describe('validation', () => {
    it('409 with a Mongolian message on duplicate registration number in the same company', async () => {
      const res = await A.post('/partners', org('Өөр нэр', ' 1234567 ')).expect(409);
      expect(messageOf(res.body)).toContain('1234567 регистрийн дугаартай харилцагч аль хэдийн бүртгэгдсэн байна');
      expect(messageOf(res.body)).toContain('Х-00001');
    });

    it.each([
      ['organization with person regno', { type: 'organization', name: 'Буруу ХХК', registrationNumber: 'УБ12345678' }],
      ['organization with 6 digits', { type: 'organization', name: 'Буруу ХХК', registrationNumber: '123456' }],
      ['organization with 8 digits', { type: 'organization', name: 'Буруу ХХК', registrationNumber: '12345678' }],
      ['individual with org regno', { type: 'individual', name: 'Буруу хүн', registrationNumber: '1234567' }],
      ['individual with Latin letters', { type: 'individual', name: 'Буруу хүн', registrationNumber: 'UB12345678' }],
    ])('400 for %s', async (_label, body) => {
      const res = await A.post('/partners', body).expect(400);
      expect(messageOf(res.body)).toContain('Регистрийн дугаар буруу');
    });

    it('400 on schema errors (short name, bad email, unknown type)', async () => {
      await A.post('/partners', org('А')).expect(400);
      await A.post('/partners', org('Зөв нэр', null, { email: 'not-an-email' })).expect(400);
      await A.post('/partners', { type: 'company', name: 'Зөв нэр' }).expect(400);
    });
  });

  describe('get / patch', () => {
    let target: PartnerDto;
    let other: PartnerDto;

    beforeAll(async () => {
      target = await create(A, org('Засварлах ХХК', '7654321'));
      other = await create(A, org('Бусад ХХК', '7000001'));
    });

    it('gets a partner by id; 404 for missing; 400 for malformed id', async () => {
      const res = await A.get(`/partners/${target.id}`).expect(200);
      expect(res.body).toEqual(target);
      await A.get('/partners/00000000-0000-4000-8000-000000000000').expect(404);
      const bad = await A.get('/partners/not-a-uuid').expect(400);
      expect(messageOf(bad.body)).toBe('Харилцагчийн ID буруу байна');
    });

    it('patches only the sent fields and sets updated_at', async () => {
      const readUpdatedAt = () =>
        ctx.db.withTenant(companyA, async (tx) => {
          const r = await tx.execute(
            sql`select (extract(epoch from updated_at) * 1000000)::bigint::text as us
                  from partners.partners where company_id = ${companyA} and id = ${target.id}`,
          );
          return BigInt((r.rows[0] as { us: string }).us);
        });
      const before = await readUpdatedAt();

      const res = await A.patch(`/partners/${target.id}`, {
        name: ' Засварласан ХХК ',
        isVatPayer: true,
        isSupplier: true,
        address: 'УБ, СБД',
        phone: '',
      }).expect(200);
      expect(res.body).toMatchObject({
        id: target.id,
        code: target.code,
        name: 'Засварласан ХХК',
        registrationNumber: '7654321',
        isVatPayer: true,
        isCustomer: true,
        isSupplier: true,
        address: 'УБ, СБД',
        phone: null,
      });
      const after = await readUpdatedAt();
      expect(after > before).toBe(true);

      // хоосон patch → өөрчлөлтгүй
      const same = await A.patch(`/partners/${target.id}`, {}).expect(200);
      expect(same.body).toEqual(res.body);
    });

    it('validates the merged type + registration number', async () => {
      // Зөвхөн type ирсэн: одоогийн 7 оронтой регистр хувь хүнд тохирохгүй
      const r1 = await A.patch(`/partners/${target.id}`, { type: 'individual' }).expect(400);
      expect(messageOf(r1.body)).toContain('Регистрийн дугаар буруу');
      // Зөвхөн регистр ирсэн: хувь хүний регистр байгууллагад тохирохгүй
      await A.patch(`/partners/${target.id}`, { registrationNumber: 'УБ12345678' }).expect(400);
      // Хоёулаа ирвэл зөв
      const r2 = await A.patch(`/partners/${target.id}`, {
        type: 'individual',
        registrationNumber: 'аа12345678',
      }).expect(200);
      expect(r2.body).toMatchObject({ type: 'individual', registrationNumber: 'АА12345678' });
      // Регистрийг арилгаад дараа нь төрлийг дангаар нь солих боломжтой
      await A.patch(`/partners/${target.id}`, { registrationNumber: null }).expect(200);
      const r3 = await A.patch(`/partners/${target.id}`, { type: 'organization' }).expect(200);
      expect(r3.body).toMatchObject({ type: 'organization', registrationNumber: null });
      // Өөр харилцагчийн регистрийг авбал 409; өөрийнхийгөө дахин илгээвэл OK
      const dup = await A.patch(`/partners/${target.id}`, { registrationNumber: other.registrationNumber }).expect(409);
      expect(messageOf(dup.body)).toContain('аль хэдийн бүртгэгдсэн');
      await A.patch(`/partners/${other.id}`, { registrationNumber: '7000001', name: 'Бусад ХХК' }).expect(200);
    });

    it('deactivates and reactivates', async () => {
      const off = await A.patch(`/partners/${other.id}`, { isActive: false }).expect(200);
      expect(off.body.isActive).toBe(false);
      const on = await A.patch(`/partners/${other.id}`, { isActive: true }).expect(200);
      expect(on.body.isActive).toBe(true);
    });

    it('404 when patching a missing partner', async () => {
      await A.patch('/partners/00000000-0000-4000-8000-000000000000', { name: 'Хэн ч биш' }).expect(404);
    });
  });

  describe('list: search, filters, pagination', () => {
    let C: Client;

    beforeAll(async () => {
      const companyC = await createCompany(ctx, 'Компани В');
      C = client(ctx, companyC);
      await create(C, org('бэрх ХХК', '1000001', { isCustomer: true, isSupplier: false }));
      await create(C, org('Ачаа тээвэр ХХК', '1000002', { isCustomer: false, isSupplier: true }));
      await create(C, person('Энхжаргал Б', 'ЧД90010112', { isCustomer: true, isSupplier: true }));
      await create(C, org('Гоё 100%_ хувь', '1000003', { isCustomer: true }));
      const inactive = await create(C, org('Хаагдсан ХХК', '2000001', { isCustomer: false, isSupplier: true }));
      await C.patch(`/partners/${inactive.id}`, { isActive: false }).expect(200);
    });

    it('orders by name (case-insensitive) and returns totals', async () => {
      const page = await list(C);
      expect(page).toMatchObject({ total: 5, page: 1, pageSize: 50 });
      expect(page.items.map((p) => p.name)).toEqual([
        'Ачаа тээвэр ХХК',
        'бэрх ХХК',
        'Гоё 100%_ хувь',
        'Хаагдсан ХХК',
        'Энхжаргал Б',
      ]);
    });

    it('paginates', async () => {
      const p1 = await list(C, '?page=1&pageSize=2');
      const p2 = await list(C, '?page=2&pageSize=2');
      const p3 = await list(C, '?page=3&pageSize=2');
      expect(p1).toMatchObject({ total: 5, page: 1, pageSize: 2 });
      expect([...p1.items, ...p2.items, ...p3.items].map((p) => p.name)).toEqual((await list(C)).items.map((p) => p.name));
      expect(p3.items).toHaveLength(1);
      expect((await list(C, '?page=4&pageSize=2')).items).toEqual([]);
      await C.get('/partners?pageSize=500').expect(400);
      await C.get('/partners?page=0').expect(400);
    });

    it('searches name (case-insensitive Cyrillic), registration number and code', async () => {
      const q = async (s: string) => (await list(C, `?search=${encodeURIComponent(s)}`)).items.map((p) => p.name);
      expect(await q('БЭРХ')).toEqual(['бэрх ХХК']);
      expect(await q('тээв')).toEqual(['Ачаа тээвэр ХХК']);
      expect(await q('1000002')).toEqual(['Ачаа тээвэр ХХК']);
      expect(await q('чд9001')).toEqual(['Энхжаргал Б']);
      expect(await q('х-00003')).toEqual(['Энхжаргал Б']);
      // LIKE-ийн тусгай тэмдэгт шууд утгаараа
      expect(await q('%_')).toEqual(['Гоё 100%_ хувь']);
      expect(await q('   ')).toHaveLength(5);
      expect(await q('байхгүй')).toEqual([]);
    });

    it('filters by type, role, isActive (combined with search)', async () => {
      const names = async (query: string) => (await list(C, query)).items.map((p) => p.name);
      expect(await names('?type=individual')).toEqual(['Энхжаргал Б']);
      expect(await names('?role=supplier')).toEqual(['Ачаа тээвэр ХХК', 'Хаагдсан ХХК', 'Энхжаргал Б']);
      expect(await names('?role=customer')).toEqual(['бэрх ХХК', 'Гоё 100%_ хувь', 'Энхжаргал Б']);
      expect(await names('?isActive=false')).toEqual(['Хаагдсан ХХК']);
      expect(await names('?role=supplier&isActive=true&type=organization')).toEqual(['Ачаа тээвэр ХХК']);
      expect(await names(`?role=supplier&search=${encodeURIComponent('ХХК')}`)).toEqual([
        'Ачаа тээвэр ХХК',
        'Хаагдсан ХХК',
      ]);
      await C.get('/partners?role=vendor').expect(400);
      await C.get('/partners?type=company').expect(400);
      await C.get('/partners?isActive=yes').expect(400);
    });
  });

  describe('tenant isolation', () => {
    let aPartner: PartnerDto;

    beforeAll(async () => {
      aPartner = await create(A, org('Зөвхөн А-гийн ХХК', '3000001'));
    });

    it("404 for another company's partner (get + patch); list never leaks", async () => {
      await B.get(`/partners/${aPartner.id}`).expect(404);
      await B.patch(`/partners/${aPartner.id}`, { name: 'Хулгай' }).expect(404);
      const bList = await list(B, '?pageSize=200');
      expect(bList.items.find((p) => p.id === aPartner.id)).toBeUndefined();
      expect((await list(B, '?search=3000001')).total).toBe(0);
      // А-гийнх өөрчлөгдөөгүй
      expect((await A.get(`/partners/${aPartner.id}`).expect(200)).body.name).toBe('Зөвхөн А-гийн ХХК');
    });

    it('RLS hides other tenants even without a company_id filter', async () => {
      const count = await ctx.db.withTenant(companyB, async (tx) => {
        const r = await tx.execute(sql`select count(*)::int as n from partners.partners where id = ${aPartner.id}`);
        return (r.rows[0] as { n: number }).n;
      });
      expect(count).toBe(0);
      const noTenant = await ctx.db.db.execute(sql`select count(*)::int as n from partners.partners`);
      expect((noTenant.rows[0] as { n: number }).n).toBe(0);
    });
  });

  describe('roles', () => {
    it('viewer can read but not create or patch', async () => {
      const viewer = client(ctx, companyA, 'viewer');
      await viewer.get('/partners').expect(200);
      const any = (await list(A)).items[0];
      await viewer.get(`/partners/${any.id}`).expect(200);
      await viewer.post('/partners', org('Харагч ХХК', null)).expect(403);
      await viewer.patch(`/partners/${any.id}`, { name: 'Харагч' }).expect(403);
    });

    it.each(['owner', 'chief_accountant', 'accountant', 'cashier'])('%s can create', async (role) => {
      const api = client(ctx, companyA, role);
      const p = await create(api, person(`Эрх ${role}`, null));
      await api.patch(`/partners/${p.id}`, { note: role }).expect(200);
    });
  });

  describe('PartnersService.assertUsablePartner (reuse by other modules)', () => {
    let svc: PartnersService;

    beforeAll(() => {
      svc = ctx.app.get(PartnersService);
    });

    it('returns an active partner of the company, rejects others with 400', async () => {
      const active = await create(A, org('Идэвхтэй ХХК', '4000001'));
      const inactive = await create(A, org('Идэвхгүй ХХК', '4000002'));
      await A.patch(`/partners/${inactive.id}`, { isActive: false }).expect(200);
      const bOnly = await create(B, org('Б-гийн ХХК', '4000003'));

      const row = await ctx.db.withTenant(companyA, (tx) => svc.assertUsablePartner(tx, companyA, active.id));
      expect(row).toMatchObject({ id: active.id, name: 'Идэвхтэй ХХК', companyId: companyA });

      const expect400 = async (id: string, msg: string) => {
        const err = await ctx.db
          .withTenant(companyA, (tx) => svc.assertUsablePartner(tx, companyA, id))
          .then(() => null)
          .catch((e: { getStatus?: () => number; message: string }) => e);
        expect(err?.getStatus?.()).toBe(400);
        expect(err?.message).toContain(msg);
      };
      await expect400(inactive.id, 'идэвхгүй байна');
      await expect400(bOnly.id, 'Харилцагч олдсонгүй');
      await expect400('00000000-0000-4000-8000-000000000000', 'Харилцагч олдсонгүй');
      await expect400('not-a-uuid', 'Харилцагч олдсонгүй');
    });
  });

  describe('bank accounts', () => {
    it('persists bankAccounts (trim, de-duplicate, keep order)', async () => {
      const p = await create(B, org('Банк тест ХХК', '7654321', { bankAccounts: [' 5000111 ', '5000222', '5000111'] }));
      expect(p.bankAccounts).toEqual(['5000111', '5000222']);
      const res = await B.patch(`/partners/${p.id}`, { bankAccounts: ['9000333', '9000333'] });
      expect(res.status).toBe(200);
      expect(res.body.bankAccounts).toEqual(['9000333']);
    });

  });
});
