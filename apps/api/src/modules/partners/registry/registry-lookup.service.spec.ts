import { BadRequestException, Logger } from '@nestjs/common';
import type { RegistryLookupResult } from '@sanhuu/shared';
import { RegistryLookupClient } from './registry-lookup.client';
import { REGISTRY_CACHE_MAX_ENTRIES, REGISTRY_CACHE_TTL_MS, RegistryLookupService } from './registry-lookup.service';

class FakeClient extends RegistryLookupClient {
  calls: string[] = [];
  impl: (regNo: string) => Promise<RegistryLookupResult> = async (regNo) => ({
    found: true,
    registrationNumber: regNo,
    name: 'Тест ХХК',
    isVatPayer: true,
    isCityTaxPayer: false,
  });
  lookup(regNo: string): Promise<RegistryLookupResult> {
    this.calls.push(regNo);
    return this.impl(regNo);
  }
}

describe('RegistryLookupService', () => {
  let client: FakeClient;
  let service: RegistryLookupService;
  let now: number;

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    client = new FakeClient();
    service = new RegistryLookupService(client);
    now = 1_000_000;
    service.now = () => now;
  });
  afterEach(() => jest.restoreAllMocks());

  it.each([undefined, '', '   ', ['1234567'], 123])('rejects missing regNo (%p) with 400', async (v) => {
    await expect(service.lookup(v)).rejects.toBeInstanceOf(BadRequestException);
    expect(client.calls).toHaveLength(0);
  });

  it.each(['123456', '12345678', 'UB12345678', 'УБ1234567', 'abc'])('rejects malformed regNo %p with 400', async (v) => {
    await expect(service.lookup(v)).rejects.toBeInstanceOf(BadRequestException);
    expect(client.calls).toHaveLength(0);
  });

  it('normalizes the regNo before calling the client', async () => {
    const r = await service.lookup(' уб12345678 ');
    expect(client.calls).toEqual(['УБ12345678']);
    expect(r).toMatchObject({ found: true, registrationNumber: 'УБ12345678', name: 'Тест ХХК' });
  });

  it('caches found results for 24h', async () => {
    await service.lookup('1234567');
    now += REGISTRY_CACHE_TTL_MS - 1;
    await service.lookup('1234567');
    expect(client.calls).toHaveLength(1);

    now += 2;
    await service.lookup('1234567');
    expect(client.calls).toHaveLength(2);
  });

  it('evicts the oldest entry when the cache is full', async () => {
    const regNo = (i: number) => String(1_000_000 + i);
    for (let i = 0; i < REGISTRY_CACHE_MAX_ENTRIES; i++) await service.lookup(regNo(i));
    await service.lookup(regNo(REGISTRY_CACHE_MAX_ENTRIES)); // дүүрсэн → regNo(0) хаягдана
    client.calls.length = 0;
    await service.lookup(regNo(1));
    expect(client.calls).toEqual([]);
    await service.lookup(regNo(0));
    expect(client.calls).toEqual([regNo(0)]);
  });

  it('does not cache not-found results', async () => {
    client.impl = async (regNo) => ({
      found: false,
      registrationNumber: regNo,
      name: null,
      isVatPayer: null,
      isCityTaxPayer: null,
    });
    await service.lookup('1234567');
    await service.lookup('1234567');
    expect(client.calls).toHaveLength(2);
  });

  it('turns client errors into found=false (never throws) and does not cache them', async () => {
    client.impl = () => Promise.reject(new Error('boom'));
    await expect(service.lookup('1234567')).resolves.toEqual({
      found: false,
      registrationNumber: '1234567',
      name: null,
      isVatPayer: null,
      isCityTaxPayer: null,
    });
    client.impl = new FakeClient().impl;
    await expect(service.lookup('1234567')).resolves.toMatchObject({ found: true });
    expect(client.calls).toHaveLength(2);
  });

  it('treats a malformed client result as not found', async () => {
    client.impl = async () => ({ found: true }) as unknown as RegistryLookupResult;
    await expect(service.lookup('1234567')).resolves.toMatchObject({ found: false, name: null });
    client.impl = async (regNo) => ({
      found: true,
      registrationNumber: regNo,
      name: null,
      isVatPayer: null,
      isCityTaxPayer: null,
    });
    await expect(service.lookup('1234567')).resolves.toMatchObject({ found: false });
  });

  it('always echoes the requested regNo', async () => {
    client.impl = async () => ({
      found: true,
      registrationNumber: '7654321',
      name: 'Өөр',
      isVatPayer: false,
      isCityTaxPayer: false,
    });
    await expect(service.lookup('1234567')).resolves.toMatchObject({ registrationNumber: '1234567' });
  });
});
