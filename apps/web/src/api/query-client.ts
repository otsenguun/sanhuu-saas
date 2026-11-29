import { QueryClient } from '@tanstack/react-query';
import { ApiRequestError } from './errors';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      // 4xx алдааг дахин оролдохгүй
      retry: (count, err) => {
        if (err instanceof ApiRequestError && err.status >= 400 && err.status < 500) return false;
        return count < 1;
      },
    },
    mutations: { retry: false },
  },
});
