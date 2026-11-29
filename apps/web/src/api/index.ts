import type { ApiClient } from './client';
import { createHttpApi } from './http';

/** VITE_API_MOCK=true бол mock (санах ойн) API, үгүй бол жинхэнэ backend */
export const isMockApi = import.meta.env.VITE_API_MOCK === 'true';

/**
 * Mock-ийг динамик import-оор ачаална: `import.meta.env.VITE_API_MOCK` build үед тогтмол болж орлогддог тул
 * production build-д (mock биш) энэ салбар үхсэн код болж, mock модуль, seed өгөгдөл bundle-д орохгүй.
 * Бүх method async тул эхний дуудлага mock модулийг ачаалтал хүлээнэ.
 */
function createLazyApi(load: () => Promise<ApiClient>): ApiClient {
  let instance: Promise<ApiClient> | null = null;
  const get = () => (instance ??= load());
  return new Proxy({} as ApiClient, {
    get(_target, prop) {
      // Promise-тэй андуурагдахгүйн тулд (await api гэх мэт)
      if (prop === 'then' || typeof prop === 'symbol') return undefined;
      return (...args: unknown[]) =>
        get().then((client) => (client[prop as keyof ApiClient] as (...a: unknown[]) => Promise<unknown>)(...args));
    },
  });
}

export const api: ApiClient =
  import.meta.env.VITE_API_MOCK === 'true'
    ? createLazyApi(() => import('./mock/mock-api').then((m) => m.createMockApi()))
    : createHttpApi('/api');

export type { ApiClient } from './client';
export { ApiRequestError, errorMessage, isApiError } from './errors';
