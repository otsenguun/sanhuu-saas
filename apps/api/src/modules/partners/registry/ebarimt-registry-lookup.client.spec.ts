import { Logger } from '@nestjs/common';
import { DEFAULT_EBARIMT_INFO_URL, EbarimtRegistryLookupClient, mapEbarimtInfo } from './ebarimt-registry-lookup.client';

const NOT_FOUND = (regNo: string) => ({
  found: false,
  registrationNumber: regNo,
  name: null,
  isVatPayer: null,
  isCityTaxPayer: null,
});

describe('mapEbarimtInfo', () => {
  it('maps the documented response', () => {
    expect(mapEbarimtInfo('1234567', { name: ' Тест ХХК ', vatpayer: true, citypayer: false, found: true })).toEqual({
      found: true,
      registrationNumber: '1234567',
      name: 'Тест ХХК',
      isVatPayer: true,
      isCityTaxPayer: false,
    });
  });

  it('tolerates string/number booleans and missing flags', () => {
    expect(mapEbarimtInfo('1234567', { name: 'А', found: 'true', vatpayer: 'false', citypayer: 1 })).toMatchObject({
      found: true,
      isVatPayer: false,
      isCityTaxPayer: true,
    });
    expect(mapEbarimtInfo('1234567', { name: 'А', found: true })).toMatchObject({
      found: true,
      isVatPayer: null,
      isCityTaxPayer: null,
    });
  });

  it.each([
    ['null', null],
    ['string', 'oops'],
    ['array', [{ name: 'А', found: true }]],
    ['found=false', { name: 'А', found: false }],
    ['found missing', { name: 'А', vatpayer: true }],
    ['name missing', { found: true, vatpayer: true }],
    ['blank name', { found: true, name: '   ' }],
    ['name not a string', { found: true, name: 42 }],
  ])('treats unexpected payload (%s) as not found', (_label, body) => {
    expect(mapEbarimtInfo('1234567', body)).toEqual(NOT_FOUND('1234567'));
  });
});

describe('EbarimtRegistryLookupClient', () => {
  let fetchSpy: jest.SpyInstance;
  let client: EbarimtRegistryLookupClient;

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    fetchSpy = jest.spyOn(globalThis, 'fetch');
    client = new EbarimtRegistryLookupClient();
  });
  afterEach(() => jest.restoreAllMocks());

  const jsonResponse = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

  it('calls ${EBARIMT_INFO_URL}?regno= with the encoded registration number', async () => {
    fetchSpy.mockResolvedValue(jsonResponse({ name: 'Иргэн', vatpayer: false, citypayer: false, found: true }));
    const r = await client.lookup('УБ12345678');
    expect(r).toMatchObject({ found: true, name: 'Иргэн', registrationNumber: 'УБ12345678' });
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${DEFAULT_EBARIMT_INFO_URL}?regno=${encodeURIComponent('УБ12345678')}`);
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('returns not found on HTTP errors', async () => {
    fetchSpy.mockResolvedValue(jsonResponse({ found: true, name: 'X' }, 500));
    await expect(client.lookup('1234567')).resolves.toEqual(NOT_FOUND('1234567'));
  });

  it('returns not found on non-JSON body', async () => {
    fetchSpy.mockResolvedValue(new Response('<html>maintenance</html>', { status: 200 }));
    await expect(client.lookup('1234567')).resolves.toEqual(NOT_FOUND('1234567'));
  });

  it('returns not found on network errors', async () => {
    fetchSpy.mockRejectedValue(new TypeError('fetch failed'));
    await expect(client.lookup('1234567')).resolves.toEqual(NOT_FOUND('1234567'));
  });

  it('aborts after the timeout and returns not found', async () => {
    client.timeoutMs = 20;
    fetchSpy.mockImplementation(
      (_url: unknown, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
        }),
    );
    const started = Date.now();
    await expect(client.lookup('1234567')).resolves.toEqual(NOT_FOUND('1234567'));
    expect(Date.now() - started).toBeLessThan(2_000);
  });
});
