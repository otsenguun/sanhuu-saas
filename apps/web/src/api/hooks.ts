import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CompanySummary,
  CreateAccountInput,
  CreateCompanyInput,
  JournalEntryInput,
  ReverseInput,
  UpdateAccountInput,
} from '@sanhuu/shared';
import { api } from './index';
import type { DateRange, GeneralLedgerParams, JournalEntryListQuery } from './client';
import { useSession } from '@/auth/session-context';

/** Query key-ууд. Tenant өгөгдөл компанийн id-тай тул компани солиход cache холилдохгүй. */
export const qk = {
  companies: (userId: string | undefined) => ['companies', userId ?? 'anon'] as const,
  tenant: (cid: string | null) => ['tenant', cid] as const,
  accounts: (cid: string | null) => ['tenant', cid, 'accounts'] as const,
  periods: (cid: string | null, year: number) => ['tenant', cid, 'periods', year] as const,
  entries: (cid: string | null, q: JournalEntryListQuery) => ['tenant', cid, 'entries', 'list', q] as const,
  entry: (cid: string | null, id: string | undefined) => ['tenant', cid, 'entries', 'detail', id] as const,
  trialBalance: (cid: string | null, r: DateRange) => ['tenant', cid, 'reports', 'trial-balance', r] as const,
  generalLedger: (cid: string | null, p: GeneralLedgerParams) => ['tenant', cid, 'reports', 'general-ledger', p] as const,
};

/* ---------------- Компани ---------------- */

export function useCompanies() {
  const { status, user } = useSession();
  return useQuery({
    queryKey: qk.companies(user?.id),
    queryFn: () => api.listCompanies(),
    enabled: status === 'authenticated',
  });
}

/** Сонгосон компани (гишүүн биш эсвэл олдохгүй бол null) */
export function useCurrentCompany(): { company: CompanySummary | null; isLoading: boolean } {
  const { companyId } = useSession();
  const { data, isLoading } = useCompanies();
  return { company: data?.find((c) => c.id === companyId) ?? null, isLoading };
}

export function useCreateCompany() {
  const qc = useQueryClient();
  const { user } = useSession();
  return useMutation({
    mutationFn: (input: CreateCompanyInput) => api.createCompany(input),
    onSuccess: (company) => {
      // Шууд сонгож шилжихэд RequireCompany шинэ компанийг таних ёстой
      qc.setQueryData<CompanySummary[]>(qk.companies(user?.id), (old) => [
        ...(old ?? []).filter((c) => c.id !== company.id),
        company,
      ]);
      return qc.invalidateQueries({ queryKey: qk.companies(user?.id) });
    },
  });
}

/* ---------------- Tenant туслах ---------------- */

function useTenant() {
  const { companyId, status } = useSession();
  return { cid: companyId, enabled: status === 'authenticated' && !!companyId };
}

function useInvalidateTenant() {
  const qc = useQueryClient();
  const { cid } = useTenant();
  return () => qc.invalidateQueries({ queryKey: qk.tenant(cid) });
}

/* ---------------- Дансны төлөвлөгөө ---------------- */

export function useAccounts() {
  const { cid, enabled } = useTenant();
  return useQuery({
    queryKey: qk.accounts(cid),
    queryFn: () => api.listAccounts(),
    enabled,
    staleTime: 5 * 60_000,
  });
}

export function useCreateAccount() {
  const invalidate = useInvalidateTenant();
  return useMutation({
    mutationFn: (input: CreateAccountInput) => api.createAccount(input),
    onSuccess: invalidate,
  });
}

export function useUpdateAccount() {
  const invalidate = useInvalidateTenant();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateAccountInput }) => api.updateAccount(id, input),
    onSuccess: invalidate,
  });
}

/* ---------------- Тайлант үе ---------------- */

export function usePeriods(year: number) {
  const { cid, enabled } = useTenant();
  return useQuery({
    queryKey: qk.periods(cid, year),
    queryFn: () => api.listPeriods(year),
    enabled,
  });
}

export function useClosePeriod() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: (id: string) => api.closePeriod(id), onSuccess: invalidate });
}

export function useReopenPeriod() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: (id: string) => api.reopenPeriod(id), onSuccess: invalidate });
}

/* ---------------- Журналын бичилт ---------------- */

export function useJournalEntries(query: JournalEntryListQuery) {
  const { cid, enabled } = useTenant();
  return useQuery({
    queryKey: qk.entries(cid, query),
    queryFn: () => api.listJournalEntries(query),
    enabled,
    placeholderData: keepPreviousData,
  });
}

export function useJournalEntry(id: string | undefined) {
  const { cid, enabled } = useTenant();
  return useQuery({
    queryKey: qk.entry(cid, id),
    queryFn: () => api.getJournalEntry(id!),
    enabled: enabled && !!id,
  });
}

export function useSaveJournalEntry() {
  const invalidate = useInvalidateTenant();
  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: JournalEntryInput }) =>
      id ? api.updateJournalEntry(id, input) : api.createJournalEntry(input),
    onSuccess: invalidate,
  });
}

export function useDeleteJournalEntry() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: (id: string) => api.deleteJournalEntry(id), onSuccess: invalidate });
}

export function usePostJournalEntry() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: (id: string) => api.postJournalEntry(id), onSuccess: invalidate });
}

export function useReverseJournalEntry() {
  const invalidate = useInvalidateTenant();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: ReverseInput }) => api.reverseJournalEntry(id, input),
    onSuccess: invalidate,
  });
}

/* ---------------- Тайлан ---------------- */

export function useTrialBalance(range: DateRange | null) {
  const { cid, enabled } = useTenant();
  return useQuery({
    queryKey: qk.trialBalance(cid, range ?? { from: '', to: '' }),
    queryFn: () => api.getTrialBalance(range!),
    enabled: enabled && !!range,
    placeholderData: keepPreviousData,
  });
}

export function useGeneralLedger(params: GeneralLedgerParams | null) {
  const { cid, enabled } = useTenant();
  return useQuery({
    queryKey: qk.generalLedger(cid, params ?? { accountId: '', from: '', to: '' }),
    queryFn: () => api.getGeneralLedger(params!),
    enabled: enabled && !!params,
    placeholderData: keepPreviousData,
  });
}
