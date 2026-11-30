import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { isMfaChallenge, type LoginInput, type MeResponse, type MfaChallenge, type MfaLoginInput, type RegisterInput, type UserDto } from '@sanhuu/shared';
import { api } from '@/api';
import { companyStore, sessionEvents, tokenStore } from '@/api/session';
import { qk } from '@/api/hooks';
import { SessionContext, type SessionStatus, type SessionValue } from './session-context';

/**
 * Хуудас ачаалахад нэг л удаа: refresh cookie-гоор access token авч, /auth/me дуудна.
 * (StrictMode-д effect 2 удаа ажилладаг тул refresh token rotation эвдэрхээс сэргийлж module түвшинд хадгална.)
 */
let bootstrapPromise: Promise<MeResponse | null> | null = null;
function bootstrapSession(): Promise<MeResponse | null> {
  bootstrapPromise ??= (async () => {
    try {
      await api.refresh();
      return await api.me();
    } catch {
      tokenStore.set(null);
      return null;
    }
  })();
  return bootstrapPromise;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<SessionStatus>('loading');
  const [user, setUser] = useState<UserDto | null>(null);
  const [companyId, setCompanyId] = useState<string | null>(() => companyStore.get());

  useEffect(() => {
    let cancelled = false;
    void bootstrapSession().then((me) => {
      if (cancelled) return;
      if (me) {
        queryClient.setQueryData(qk.companies(me.user.id), me.companies);
        setUser(me.user);
        setStatus('authenticated');
      } else {
        setStatus('anonymous');
      }
    });
    return () => {
      cancelled = true;
    };
  }, [queryClient]);

  // Refresh амжилтгүй болбол (session дууссан) нэвтрэх хуудас руу
  useEffect(
    () =>
      sessionEvents.onUnauthorized(() => {
        queryClient.clear();
        setUser(null);
        setStatus('anonymous');
      }),
    [queryClient],
  );

  const selectCompany = useCallback(
    (id: string | null) => {
      companyStore.set(id);
      setCompanyId(id);
    },
    [],
  );

  const login = useCallback(
    async (input: LoginInput): Promise<MfaChallenge | null> => {
      const res = await api.login(input);
      if (isMfaChallenge(res)) return res;
      queryClient.clear();
      setUser(res.user);
      setStatus('authenticated');
      return null;
    },
    [queryClient],
  );

  const loginMfa = useCallback(
    async (input: MfaLoginInput) => {
      const res = await api.loginMfa(input);
      queryClient.clear();
      setUser(res.user);
      setStatus('authenticated');
    },
    [queryClient],
  );

  const register = useCallback(
    async (input: RegisterInput) => {
      const res = await api.register(input);
      queryClient.clear();
      setUser(res.user);
      setStatus('authenticated');
    },
    [queryClient],
  );

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      /* сервер алдаа өгсөн ч локалаар гаргана */
    }
    tokenStore.set(null);
    queryClient.clear();
    setUser(null);
    setStatus('anonymous');
  }, [queryClient]);

  const value = useMemo<SessionValue>(
    () => ({ status, user, companyId, selectCompany, login, loginMfa, register, logout }),
    [status, user, companyId, selectCompany, login, loginMfa, register, logout],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}
