import type { ApiClient } from './client';
import { createHttpApi } from './http';
import { createMockApi } from './mock/mock-api';

/** VITE_API_MOCK=true бол mock (санах ойн) API, үгүй бол жинхэнэ backend */
export const isMockApi = import.meta.env.VITE_API_MOCK === 'true';

export const api: ApiClient = isMockApi ? createMockApi() : createHttpApi('/api');

export type { ApiClient } from './client';
export { ApiRequestError, errorMessage, isApiError } from './errors';
