import { createContext, useContext } from 'react';
import type { LoginInput, MfaChallenge, MfaLoginInput, RegisterInput, UserDto } from '@sanhuu/shared';

export type SessionStatus = 'loading' | 'authenticated' | 'anonymous';

export type SessionValue = {
  status: SessionStatus;
  user: UserDto | null;
  /** Сонгосон компанийн id (localStorage-д хадгалагдана). Гишүүн эсэхийг useCurrentCompany шалгана. */
  companyId: string | null;
  selectCompany: (id: string | null) => void;
  /** 2FA идэвхтэй бол MfaChallenge буцаана (нэвтрэлт дуусаагүй) */
  login: (input: LoginInput) => Promise<MfaChallenge | null>;
  loginMfa: (input: MfaLoginInput) => Promise<void>;
  register: (input: RegisterInput) => Promise<void>;
  logout: () => Promise<void>;
};

export const SessionContext = createContext<SessionValue | null>(null);

export function useSession(): SessionValue {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used inside <SessionProvider>');
  return ctx;
}
