import { RegistryLookupService } from '../../src/modules/partners/registry/registry-lookup.service';
import {
  type Client,
  client,
  createCompany,
  createPartnersTestApp,
  destroyPartnersTestApp,
  type PartnersTestContext,
} from './partners-test-app';

jest.setTimeout(60_000);

describe('Partners: registry lookup with a fake client (e2e)', () => {
  let ctx: PartnersTestContext;
  let api: Client;

  beforeAll(async () => {
    ctx = await createPartnersTestApp();
    api = client(ctx, await createCompany(ctx), 'viewer');
    ctx.registry.registry.set('1234567', { name: 'Тест Трейд ХХК', isVatPayer: true, isCityTaxPayer: false });
    ctx.registry.registry.set('УБ12345678', { name: 'Бат Болд', isVatPayer: false, isCityTaxPayer: false });
    ctx.registry.failing.add('9999999');
  });

  beforeEach(() => {
    ctx.registry.calls.length = 0;
    ctx.app.get(RegistryLookupService).clearCache();
  });

  afterAll(async () => {
    await destroyPartnersTestApp(ctx);
  });

  it('found (organization) — any member may look up; result is cached', async () => {
    const res = await api.get('/partners/lookup?regNo=1234567').expect(200);
    expect(res.body).toEqual({
      found: true,
      registrationNumber: '1234567',
      name: 'Тест Трейд ХХК',
      isVatPayer: true,
      isCityTaxPayer: false,
    });
    await api.get('/partners/lookup?regNo=1234567').expect(200);
    expect(ctx.registry.calls).toEqual(['1234567']);
  });

  it('found (individual), regNo normalized', async () => {
    const res = await api.get(`/partners/lookup?regNo=${encodeURIComponent(' уб12345678 ')}`).expect(200);
    expect(res.body).toMatchObject({ found: true, registrationNumber: 'УБ12345678', name: 'Бат Болд' });
    expect(ctx.registry.calls).toEqual(['УБ12345678']);
  });

  it('not found → found:false (not cached)', async () => {
    const empty = { found: false, registrationNumber: '7654321', name: null, isVatPayer: null, isCityTaxPayer: null };
    expect((await api.get('/partners/lookup?regNo=7654321').expect(200)).body).toEqual(empty);
    await api.get('/partners/lookup?regNo=7654321').expect(200);
    expect(ctx.registry.calls).toEqual(['7654321', '7654321']);
  });

  it('client error → found:false (never 5xx)', async () => {
    const res = await api.get('/partners/lookup?regNo=9999999').expect(200);
    expect(res.body).toEqual({
      found: false,
      registrationNumber: '9999999',
      name: null,
      isVatPayer: null,
      isCityTaxPayer: null,
    });
  });

  it('400 for malformed or missing regNo (client not called)', async () => {
    for (const q of ['?regNo=123', '?regNo=12345678', '?regNo=UB12345678', '?regNo=', '', '?regNo=1234567&regNo=7654321']) {
      const res = await api.get(`/partners/lookup${q}`).expect(400);
      expect(typeof res.body.message).toBe('string');
      expect(res.body.message).toMatch(/Регистрийн дугаар/);
    }
    expect(ctx.registry.calls).toEqual([]);
  });
});
