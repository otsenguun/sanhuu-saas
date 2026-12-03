import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHttpApi } from './http';
import { companyStore, sessionEvents, tokenStore } from './session';
import { ApiRequestError } from './errors';

type Call = { url: string; init: RequestInit };

const json = (status: number, body: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const user = { id: '00000000-0000-4000-8000-000000000001', email: 'a@b.mn', fullName: 'Тест' };

describe('http ApiClient', () => {
  let calls: Call[];
  let handler: (url: string, init: RequestInit) => Response | Promise<Response>;

  beforeEach(() => {
    calls = [];
    tokenStore.set(null);
    companyStore.set(null);
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return handler(url, init);
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  const header = (c: Call, name: string) => (c.init.headers as Record<string, string>)[name];

  it('sends bearer token, X-Company-Id for ledger calls and query params', async () => {
    tokenStore.set('tok');
    companyStore.set('cid');
    handler = () => json(200, { items: [], total: 0, page: 1, pageSize: 20 });
    const api = createHttpApi('/api');
    await api.listJournalEntries({ from: '2026-01-01', status: 'posted', page: 1 });
    expect(calls[0].url).toBe('/api/ledger/journal-entries?from=2026-01-01&status=posted&page=1');
    expect(header(calls[0], 'Authorization')).toBe('Bearer tok');
    expect(header(calls[0], 'X-Company-Id')).toBe('cid');
    expect(calls[0].init.credentials).toBe('include');

    handler = () => json(200, []);
    await api.listCompanies();
    expect(header(calls[1], 'X-Company-Id')).toBeUndefined();
  });

  it('refreshes once on 401 (deduplicated) and retries', async () => {
    tokenStore.set('old');
    let refreshCount = 0;
    handler = (url, init) => {
      if (url.endsWith('/auth/refresh')) {
        refreshCount++;
        return json(200, { accessToken: 'new', user });
      }
      const auth = (init.headers as Record<string, string>).Authorization;
      return auth === 'Bearer new' ? json(200, []) : json(401, { statusCode: 401, message: 'Unauthorized' });
    };
    const api = createHttpApi('/api');
    await Promise.all([api.listAccounts(), api.listCompanies()]);
    expect(refreshCount).toBe(1);
    expect(tokenStore.get()).toBe('new');
  });

  it('emits unauthorized when refresh fails', async () => {
    tokenStore.set('old');
    const spy = vi.fn();
    const off = sessionEvents.onUnauthorized(spy);
    handler = () => json(401, { statusCode: 401, message: 'Unauthorized' });
    const api = createHttpApi('/api');
    await expect(api.me()).rejects.toMatchObject({ status: 401 });
    expect(spy).toHaveBeenCalledOnce();
    expect(tokenStore.get()).toBeNull();
    off();
  });

  it('maps API error messages (string[]) and handles 204', async () => {
    handler = () => json(400, { statusCode: 400, message: ['Мөр 1 буруу', 'Мөр 2 буруу'], error: 'Bad Request' });
    const api = createHttpApi('/api');
    const err = await api.createAccount({ code: '1', name: 'x', type: 'asset', isGroup: false, partnerLedger: null }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiRequestError);
    expect((err as ApiRequestError).message).toBe('Мөр 1 буруу\nМөр 2 буруу');

    handler = () => new Response(null, { status: 204 });
    await expect(api.deleteJournalEntry('x')).resolves.toBeUndefined();
  });

  it('does not try to refresh on failed login and stores token on success', async () => {
    handler = () => json(401, { statusCode: 401, message: 'Имэйл эсвэл нууц үг буруу' });
    const api = createHttpApi('/api');
    await expect(api.login({ email: 'a@b.mn', password: 'x' })).rejects.toThrow('Имэйл эсвэл нууц үг буруу');
    expect(calls).toHaveLength(1);

    handler = () => json(200, { accessToken: 'tok2', user });
    await api.login({ email: 'a@b.mn', password: 'x' });
    expect(tokenStore.get()).toBe('tok2');
  });

  it('reports network failures in Mongolian', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    const api = createHttpApi('/api');
    await expect(api.listCompanies()).rejects.toMatchObject({ status: 0 });
  });
});
