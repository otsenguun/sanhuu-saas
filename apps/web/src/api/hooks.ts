import { keepPreviousData, useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import type { RecurringEntryInput, RecurringGenerateInput } from '@sanhuu/shared';
import type { AdminChangePlanInput, AdminCompanyDetail, AdminCompanyQuery, AdminExtendInput, AdminManualPaymentInput, AdminUserQuery } from '@sanhuu/shared';
import type { BankRuleInput, BankStatementImportInput, BankStatementImportProfile, PostBankStatementLineInput } from '@sanhuu/shared';
import type { DataImportKind } from '@sanhuu/shared';
import { importResultFromError } from '@/lib/data-import';
import type { AutoSettleInput, Item, CreateSettlementInput, OpenItemQuery, PartnerLedger } from '@sanhuu/shared';
import type { CurrencyCode, ExchangeRateQuery, PostFxRevaluationInput, UpsertExchangeRatesInput, YearEndCloseInput } from '@sanhuu/shared';
import type {
  OrgUnitInput,
  EbarimtSettingsInput,
  IssueReceiptInput,
  AgingQuery,
  AllocationInput,
  CancelInvoiceInput,
  InvoiceKind,
  InvoicingSettingsInput,
  StatementQuery,
  UnallocatedPaymentsQuery,
  VatRegisterQuery,
  BillingInvoiceDetail,
  CheckoutInput,
  OpeningBalancesInput,
  UpdateAccountMappingInput,
  CancelCashDocumentInput,
  CashDocumentInput,
  CompanySummary,
  CompanyRole,
  CreateInvitationInput,
  MfaCodeInput,
  ForgotPasswordInput,
  ResetPasswordInput,
  ChangePasswordInput,
  MfaDisableInput,
  CreateAccountInput,
  CreateCashBankAccountInput,
  CreateCompanyInput,
  CreateFiscalYearInput,
  CreatePartnerInput,
  CreateTransactionTemplateInput,
  JournalEntryInput,
  ReverseInput,
  ReverseTransferInput,
  TransferInput,
  UpdateAccountInput,
  UpdateCashBankAccountInput,
  UpdatePartnerInput,
  UpdateTransactionTemplateInput,
} from '@sanhuu/shared';
import type {
  CancelInventoryDocumentInput,
  InventoryDocumentInput,
  InventorySettingsInput,
  ItemCardQuery,
  ItemInput,
  StockBalanceQuery,
  InventoryOpeningInput,
  StockSummaryQuery,
  WarehouseInput,
} from '@sanhuu/shared';
import type {
  ActivateAssetInput,
  AssetCategoryInput,
  AssetInput,
  AssetRegisterQuery,
  CancelDisposalInput,
  DepreciationReportQuery,
  DepreciationRunInput,
  DisposeAssetInput,
  FixedAssetSettingsInput,
  CreatePayrollRunInput,
  EmployeeInput,
  PayrollLineInput,
  PayrollAdvanceInput,
  PayrollAdvancesQuery,
  CancelPayrollAdvanceInput,
  PayrollSettingsInput,
} from '@sanhuu/shared';
import { api } from './index';
import type {
  AuditListQuery,
  AllocationListQuery,
  InvoiceInput,
  InvoiceListQuery,
  BankLineListQuery,
  CashDocumentListQuery,
  FixedAssetListQuery,
  PayrollEmployeeListQuery,
  InventoryDocListQuery,
  InventoryItemListQuery,
  DateRange,
  GeneralLedgerParams,
  JournalEntryListQuery,
  PartnerBalanceParams,
  PartnerListQuery,
  ReceiptListQuery,
} from './client';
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
  partnerBalances: (cid: string | null, p: PartnerBalanceParams) => ['tenant', cid, 'reports', 'partner-balances', p] as const,
  partners: (cid: string | null, q: PartnerListQuery) => ['tenant', cid, 'partners', 'list', q] as const,
  partner: (cid: string | null, id: string | undefined) => ['tenant', cid, 'partners', 'detail', id] as const,
  cashAccounts: (cid: string | null) => ['tenant', cid, 'treasury', 'accounts'] as const,
  cashBook: (cid: string | null, id: string, r: DateRange) => ['tenant', cid, 'treasury', 'book', id, r] as const,
  templates: (cid: string | null) => ['tenant', cid, 'treasury', 'templates'] as const,
  cashDocs: (cid: string | null, q: CashDocumentListQuery) => ['tenant', cid, 'treasury', 'documents', 'list', q] as const,
  cashDoc: (cid: string | null, id: string | undefined) => ['tenant', cid, 'treasury', 'documents', 'detail', id] as const,
  billingPlans: () => ['billing', 'plans'] as const,
  subscription: (cid: string | null) => ['tenant', cid, 'billing', 'subscription'] as const,
  billingInvoices: (cid: string | null) => ['tenant', cid, 'billing', 'invoices', 'list'] as const,
  billingInvoice: (cid: string | null, id: string | null) => ['tenant', cid, 'billing', 'invoices', 'detail', id] as const,
  financialPosition: (cid: string | null, date: string) => ['tenant', cid, 'statements', 'financial-position', date] as const,
  incomeStatement: (cid: string | null, r: DateRange) => ['tenant', cid, 'statements', 'income', r] as const,
  accountMapping: (cid: string | null) => ['tenant', cid, 'statements', 'account-mapping'] as const,
  openingBalances: (cid: string | null) => ['tenant', cid, 'statements', 'opening-balances'] as const,
  invoicingSettings: (cid: string | null) => ['tenant', cid, 'invoicing', 'settings'] as const,
  invoices: (cid: string | null, kind: InvoiceKind, q: InvoiceListQuery) => ['tenant', cid, 'invoicing', 'invoices', kind, 'list', q] as const,
  invoice: (cid: string | null, kind: InvoiceKind, id: string | undefined) => ['tenant', cid, 'invoicing', 'invoices', kind, 'detail', id] as const,
  unallocated: (cid: string | null, q: UnallocatedPaymentsQuery) => ['tenant', cid, 'invoicing', 'unallocated', q] as const,
  arap: (cid: string | null, ...rest: unknown[]) => ['tenant', cid, 'arap', ...rest] as const,
  aging: (cid: string | null, q: AgingQuery) => ['tenant', cid, 'invoicing', 'reports', 'aging', q] as const,
  statementOfAccount: (cid: string | null, q: StatementQuery) => ['tenant', cid, 'invoicing', 'reports', 'statement', q] as const,
  ebarimtSettings: (cid: string | null) => ['tenant', cid, 'ebarimt', 'settings'] as const,
  receipts: (cid: string | null, q: ReceiptListQuery) => ['tenant', cid, 'ebarimt', 'receipts', 'list', q] as const,
  ebarimtStatus: (cid: string | null) => ['tenant', cid, 'ebarimt', 'status'] as const,
  members: (cid: string | null) => ['tenant', cid, 'members'] as const,
  audit: (cid: string | null, q: AuditListQuery) => ['tenant', cid, 'audit', q] as const,
  mfaStatus: () => ['mfa', 'status'] as const,
  invitation: (token: string) => ['invitation', token] as const,
  vatRegister: (cid: string | null, q: VatRegisterQuery) => ['tenant', cid, 'invoicing', 'reports', 'vat-register', q] as const,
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

/** Бүх компанийн самбар (X-Company-Id шаардахгүй) */
export function useCompaniesOverview(date: string) {
  const { status, user } = useSession();
  return useQuery({
    queryKey: [...qk.companies(user?.id), 'overview', date] as const,
    queryFn: () => api.getCompaniesOverview(date),
    enabled: status === 'authenticated',
    placeholderData: keepPreviousData,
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

/* ---------------- Iteration 11: ханш, ханшийн тэгшитгэл ---------------- */

export function useExchangeRates(q: ExchangeRateQuery = {}) {
  const { cid, enabled } = useTenant();
  return useQuery({ queryKey: ['tenant', cid, 'fx', 'rates', q] as const, queryFn: () => api.listExchangeRates(q), enabled });
}

/** Огноонд хамаарах ханш (тухайн өдрийн, эсвэл өмнөх хамгийн сүүлийн). Ханшгүй бол алдаа (404) — retry хийхгүй */
export function useEffectiveRate(currency: CurrencyCode | null | undefined, date: string | undefined) {
  const { cid, enabled } = useTenant();
  return useQuery({
    queryKey: ['tenant', cid, 'fx', 'effective', currency, date] as const,
    queryFn: () => api.getEffectiveRate(currency!, date!),
    enabled: enabled && !!currency && !!date && /^\d{4}-\d{2}-\d{2}$/.test(date),
    retry: false,
  });
}

export function useUpsertExchangeRates() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: (input: UpsertExchangeRatesInput) => api.upsertExchangeRates(input), onSuccess: invalidate });
}

export function useDeleteExchangeRate() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: (id: string) => api.deleteExchangeRate(id), onSuccess: invalidate });
}

export function useFxRevaluation(periodId: string | undefined) {
  const { cid, enabled } = useTenant();
  return useQuery({
    queryKey: ['tenant', cid, 'fx', 'revaluation', periodId] as const,
    queryFn: () => api.getFxRevaluation(periodId!),
    enabled: enabled && !!periodId,
  });
}

export function usePostFxRevaluation() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: (input: PostFxRevaluationInput) => api.postFxRevaluation(input), onSuccess: invalidate });
}

export function useCancelFxRevaluation() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: (entryId: string) => api.cancelFxRevaluation(entryId), onSuccess: invalidate });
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


/* ---------------- Давтагдах журналын бичилт ---------------- */

export function useRecurringEntries(includeInactive: boolean) {
  const { cid, enabled } = useTenant();
  return useQuery({
    queryKey: ['tenant', cid, 'recurring', 'list', includeInactive] as const,
    queryFn: () => api.listRecurringEntries(includeInactive),
    enabled,
  });
}

export function useRecurringEntry(id: string | undefined) {
  const { cid, enabled } = useTenant();
  return useQuery({
    queryKey: ['tenant', cid, 'recurring', 'detail', id] as const,
    queryFn: () => api.getRecurringEntry(id!),
    enabled: enabled && !!id,
  });
}

export function useRecurringDue(asOf: string) {
  const { cid, enabled } = useTenant();
  return useQuery({
    queryKey: ['tenant', cid, 'recurring', 'due', asOf] as const,
    queryFn: () => api.listRecurringDue(asOf),
    enabled,
  });
}

export function useSaveRecurringEntry() {
  const invalidate = useInvalidateTenant();
  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: RecurringEntryInput }) =>
      id ? api.updateRecurringEntry(id, input) : api.createRecurringEntry(input),
    onSuccess: invalidate,
  });
}

export function useDeleteRecurringEntry() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: (id: string) => api.deleteRecurringEntry(id), onSuccess: invalidate });
}

export function useGenerateRecurringEntries() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: (input: RecurringGenerateInput) => api.generateRecurringEntries(input), onSuccess: invalidate });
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

export function usePartnerBalances(params: PartnerBalanceParams | null) {
  const { cid, enabled } = useTenant();
  return useQuery({
    queryKey: qk.partnerBalances(cid, params ?? { from: '', to: '' }),
    queryFn: () => api.getPartnerBalances(params!),
    enabled: enabled && !!params,
    placeholderData: keepPreviousData,
  });
}

/* ---------------- Тайлант жил ---------------- */

export function useCreateFiscalYear() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: (input: CreateFiscalYearInput) => api.createFiscalYear(input), onSuccess: invalidate });
}

/* ---------------- Харилцагч ---------------- */

export function usePartners(query: PartnerListQuery, opts: { enabled?: boolean } = {}) {
  const { cid, enabled } = useTenant();
  return useQuery({
    queryKey: qk.partners(cid, query),
    queryFn: () => api.listPartners(query),
    enabled: enabled && (opts.enabled ?? true),
    placeholderData: keepPreviousData,
  });
}

export function usePartner(id: string | null | undefined) {
  const { cid, enabled } = useTenant();
  return useQuery({
    queryKey: qk.partner(cid, id ?? undefined),
    queryFn: () => api.getPartner(id!),
    enabled: enabled && !!id,
    staleTime: 5 * 60_000,
  });
}

/** Харилцагчийн нэр бичилт, баримт, тайланд харагддаг тул бүх tenant cache-ийг шинэчилнэ */
export function useSavePartner() {
  const invalidate = useInvalidateTenant();
  return useMutation({
    mutationFn: (v: { create: CreatePartnerInput } | { id: string; update: UpdatePartnerInput }) =>
      'create' in v ? api.createPartner(v.create) : api.updatePartner(v.id, v.update),
    onSuccess: invalidate,
  });
}

/** Регистрээр хайх (cache-лэхгүй, товч дарахад л дуудна) */
export function useRegistryLookup() {
  return useMutation({ mutationFn: (regNo: string) => api.lookupRegistry(regNo) });
}

/* ---------------- Касс, харилцах ---------------- */

export function useCashBankAccounts() {
  const { cid, enabled } = useTenant();
  return useQuery({ queryKey: qk.cashAccounts(cid), queryFn: () => api.listCashBankAccounts(), enabled });
}

export function useSaveCashBankAccount() {
  const invalidate = useInvalidateTenant();
  return useMutation({
    mutationFn: (v: { create: CreateCashBankAccountInput } | { id: string; update: UpdateCashBankAccountInput }) =>
      'create' in v ? api.createCashBankAccount(v.create) : api.updateCashBankAccount(v.id, v.update),
    onSuccess: invalidate,
  });
}

export function useCashBook(params: (DateRange & { cashBankAccountId: string }) | null) {
  const { cid, enabled } = useTenant();
  const range = params ? { from: params.from, to: params.to } : { from: '', to: '' };
  return useQuery({
    queryKey: qk.cashBook(cid, params?.cashBankAccountId ?? '', range),
    queryFn: () => api.getCashBook(params!.cashBankAccountId, range),
    enabled: enabled && !!params,
    placeholderData: keepPreviousData,
  });
}

export function useCreateTransfer() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: (input: TransferInput) => api.createTransfer(input), onSuccess: invalidate });
}

export function useReverseTransfer() {
  const invalidate = useInvalidateTenant();
  return useMutation({
    mutationFn: ({ entryId, input }: { entryId: string; input: ReverseTransferInput }) => api.reverseTransfer(entryId, input),
    onSuccess: invalidate,
  });
}

/* ---------------- Гүйлгээний загвар ---------------- */

export function useTransactionTemplates() {
  const { cid, enabled } = useTenant();
  return useQuery({
    queryKey: qk.templates(cid),
    queryFn: () => api.listTransactionTemplates(),
    enabled,
    staleTime: 5 * 60_000,
  });
}

export function useSaveTransactionTemplate() {
  const invalidate = useInvalidateTenant();
  return useMutation({
    mutationFn: (v: { create: CreateTransactionTemplateInput } | { id: string; update: UpdateTransactionTemplateInput }) =>
      'create' in v ? api.createTransactionTemplate(v.create) : api.updateTransactionTemplate(v.id, v.update),
    onSuccess: invalidate,
  });
}

/* ---------------- Мөнгөн баримт ---------------- */

/* ---------------- Банкны хуулга ---------------- */

export function useImportProfile(accountId: string | null) {
  const { cid, enabled } = useTenant();
  return useQuery({
    queryKey: ['tenant', cid, 'treasury', 'bank', 'profile', accountId],
    queryFn: () => api.getImportProfile(accountId!),
    enabled: enabled && !!accountId,
  });
}

export function useBankStatementLines(query: BankLineListQuery | null) {
  const { cid, enabled } = useTenant();
  return useQuery({
    queryKey: ['tenant', cid, 'treasury', 'bank', 'lines', query],
    queryFn: () => api.listBankStatementLines(query!),
    enabled: enabled && !!query,
    placeholderData: keepPreviousData,
  });
}

export function useImportBankStatement() {
  const invalidate = useInvalidateTenant();
  return useMutation({
    mutationFn: async ({ input, profile }: { input: BankStatementImportInput; profile: BankStatementImportProfile }) => {
      await api.saveImportProfile(input.cashBankAccountId, profile);
      return api.importBankStatement(input);
    },
    onSuccess: invalidate,
  });
}

/** Excel импорт. 400 + DataImportResult body-г алдаа биш, үр дүн (errors-той) болгон буцаана */
export function useImportData() {
  const invalidate = useInvalidateTenant();
  return useMutation({
    mutationFn: async ({ kind, rows, date, dryRun }: { kind: DataImportKind; rows: unknown[]; date?: string; dryRun: boolean }) => {
      try {
        return await api.importData(kind, date ? { date, rows } : { rows }, dryRun);
      } catch (e) {
        const r = importResultFromError(e);
        if (r) return r;
        throw e;
      }
    },
    onSuccess: (r) => {
      if (!r.dryRun && r.created > 0) invalidate();
    },
  });
}

export function usePostBankLine() {
  const invalidate = useInvalidateTenant();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: PostBankStatementLineInput }) => api.postBankStatementLine(id, input),
    onSuccess: invalidate,
  });
}

export function useBankLineAction() {
  const invalidate = useInvalidateTenant();
  return useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'ignore' | 'restore' }) =>
      action === 'ignore' ? api.ignoreBankStatementLine(id) : api.restoreBankStatementLine(id),
    onSuccess: invalidate,
  });
}

export function usePostSuggestedBankLines() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: (ids: string[]) => api.postSuggestedBankLines(ids), onSuccess: invalidate });
}

export function useBankRules() {
  const { cid, enabled } = useTenant();
  return useQuery({ queryKey: ['tenant', cid, 'treasury', 'bank', 'rules'], queryFn: () => api.listBankRules(), enabled });
}

export function useSaveBankRule() {
  const invalidate = useInvalidateTenant();
  return useMutation({
    mutationFn: (v: { id?: string; input: BankRuleInput }) => (v.id ? api.updateBankRule(v.id, v.input) : api.createBankRule(v.input)),
    onSuccess: invalidate,
  });
}

export function useDeleteBankRule() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: (id: string) => api.deleteBankRule(id), onSuccess: invalidate });
}

export function useCashDocuments(query: CashDocumentListQuery) {
  const { cid, enabled } = useTenant();
  return useQuery({
    queryKey: qk.cashDocs(cid, query),
    queryFn: () => api.listCashDocuments(query),
    enabled,
    placeholderData: keepPreviousData,
  });
}

export function useCashDocument(id: string | undefined) {
  const { cid, enabled } = useTenant();
  return useQuery({
    queryKey: qk.cashDoc(cid, id),
    queryFn: () => api.getCashDocument(id!),
    enabled: enabled && !!id,
  });
}

export function useSaveCashDocument() {
  const invalidate = useInvalidateTenant();
  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: CashDocumentInput }) =>
      id ? api.updateCashDocument(id, input) : api.createCashDocument(input),
    onSuccess: invalidate,
  });
}

export function useDeleteCashDocument() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: (id: string) => api.deleteCashDocument(id), onSuccess: invalidate });
}

/** Батлах нь журналын бичилт үүсгэдэг тул журнал, тайлан, үлдэгдэл бүгд шинэчлэгдэнэ (tenant бүхэлдээ) */
export function usePostCashDocument() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: (id: string) => api.postCashDocument(id), onSuccess: invalidate });
}

export function useCancelCashDocument() {
  const invalidate = useInvalidateTenant();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: CancelCashDocumentInput }) => api.cancelCashDocument(id, input),
    onSuccess: invalidate,
  });
}

/** Хэд хэдэн бичилтийг id-аар (кассын дэвтэрт шилжүүлэг эсэхийг source-оор ялгахад) */
export function useJournalEntriesById(ids: string[]) {
  const { cid, enabled } = useTenant();
  return useQueries({
    queries: ids.map((id) => ({
      queryKey: qk.entry(cid, id),
      queryFn: () => api.getJournalEntry(id),
      enabled,
      staleTime: 60_000,
    })),
  });
}

/* ---------------- Захиалга (billing) ---------------- */

/** Захиалгын төлөв: толгойн badge, read-only баннер. 402 ирэхэд AppLayout invalidate хийнэ. */
export function useSubscription() {
  const { cid, enabled } = useTenant();
  return useQuery({
    queryKey: qk.subscription(cid),
    queryFn: () => api.getSubscription(),
    enabled,
    staleTime: 60_000,
    refetchInterval: 10 * 60_000,
  });
}

export function useBillingPlans() {
  const { status } = useSession();
  return useQuery({
    queryKey: qk.billingPlans(),
    queryFn: () => api.listBillingPlans(),
    enabled: status === 'authenticated',
    staleTime: 10 * 60_000,
  });
}

/** owner, chief_accountant (бусад үүрэгт `enabled=false`) */
export function useBillingInvoices(enabledForRole = true) {
  const { cid, enabled } = useTenant();
  return useQuery({
    queryKey: qk.billingInvoices(cid),
    queryFn: () => api.listBillingInvoices(),
    enabled: enabled && enabledForRole,
  });
}

export function useCheckout() {
  const qc = useQueryClient();
  const { cid } = useTenant();
  return useMutation({
    mutationFn: (input: CheckoutInput) => api.checkout(input),
    onSuccess: (invoice) => {
      qc.setQueryData(qk.billingInvoice(cid, invoice.id), invoice);
      return qc.invalidateQueries({ queryKey: qk.billingInvoices(cid) });
    },
  });
}

/** Гэрээ: QR харуулж байх хугацаанд ~5 секунд тутам төлөв шалгана */
export const INVOICE_POLL_MS = 5000;

/**
 * Нэхэмжлэхийн төлөв (pending үед polling). paid болмогц захиалга, нэхэмжлэхийн жагсаалт шинэчлэгдэнэ
 * (canWrite сэргэж баннер алга болно).
 */
export function useBillingInvoiceStatus(id: string | null) {
  const { cid, enabled } = useTenant();
  const qc = useQueryClient();
  return useQuery({
    queryKey: qk.billingInvoice(cid, id),
    queryFn: async () => {
      const prev = qc.getQueryData<BillingInvoiceDetail>(qk.billingInvoice(cid, id));
      const invoice = await api.getBillingInvoiceStatus(id!);
      if (invoice.status !== 'pending' && prev?.status !== invoice.status) {
        void qc.invalidateQueries({ queryKey: qk.subscription(cid) });
        void qc.invalidateQueries({ queryKey: qk.billingInvoices(cid) });
      }
      return invoice;
    },
    enabled: enabled && !!id,
    staleTime: 0,
    refetchInterval: (q) => (q.state.data?.status === 'pending' ? INVOICE_POLL_MS : false),
    refetchIntervalInBackground: true,
  });
}

/* ---------------- Санхүүгийн тайлан ---------------- */

export function useFinancialPosition(date: string | null) {
  const { cid, enabled } = useTenant();
  return useQuery({
    queryKey: qk.financialPosition(cid, date ?? ''),
    queryFn: () => api.getFinancialPosition({ date: date! }),
    enabled: enabled && !!date,
    placeholderData: keepPreviousData,
  });
}

export function useIncomeStatement(range: DateRange | null) {
  const { cid, enabled } = useTenant();
  return useQuery({
    queryKey: qk.incomeStatement(cid, range ?? { from: '', to: '' }),
    queryFn: () => api.getIncomeStatement(range!),
    enabled: enabled && !!range,
    placeholderData: keepPreviousData,
  });
}

/** Iteration 12: МГТ */
export function useCashFlow(range: DateRange | null) {
  const { cid, enabled } = useTenant();
  return useQuery({
    queryKey: ['tenant', cid, 'statements', 'cash-flow', range] as const,
    queryFn: () => api.getCashFlow(range!),
    enabled: enabled && !!range,
    placeholderData: keepPreviousData,
  });
}

export function useEquityChanges(range: DateRange | null) {
  const { cid, enabled } = useTenant();
  return useQuery({
    queryKey: ['tenant', cid, 'statements', 'equity-changes', range] as const,
    queryFn: () => api.getEquityChanges(range!),
    enabled: enabled && !!range,
    placeholderData: keepPreviousData,
  });
}

export function useAccountMapping() {
  const { cid, enabled } = useTenant();
  return useQuery({ queryKey: qk.accountMapping(cid), queryFn: () => api.getAccountMapping(), enabled });
}

/** Мөрийн холбоос зөвхөн санхүүгийн тайланд нөлөөлнө */
export function useUpdateAccountMapping() {
  const qc = useQueryClient();
  const { cid } = useTenant();
  return useMutation({
    mutationFn: ({ accountId, input }: { accountId: string; input: UpdateAccountMappingInput }) =>
      api.updateAccountMapping(accountId, input),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['tenant', cid, 'statements'] }),
  });
}

export function useOpeningBalances() {
  const { cid, enabled } = useTenant();
  return useQuery({ queryKey: qk.openingBalances(cid), queryFn: () => api.getOpeningBalances(), enabled });
}

/** Эхний үлдэгдэл журнал, гүйлгээ баланс, СБТ, касс/харилцахын үлдэгдэлд нөлөөлнө — tenant бүхэлдээ шинэчлэгдэнэ */
export function useSaveOpeningBalances() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: (input: OpeningBalancesInput) => api.saveOpeningBalances(input), onSuccess: invalidate });
}

/* ---------------- Борлуулалт, худалдан авалт (invoicing) ---------------- */

export function useInvoicingSettings() {
  const { cid, enabled } = useTenant();
  return useQuery({ queryKey: qk.invoicingSettings(cid), queryFn: () => api.getInvoicingSettings(), enabled });
}

export function useSaveInvoicingSettings() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: (input: InvoicingSettingsInput) => api.updateInvoicingSettings(input), onSuccess: invalidate });
}

export function useInvoices(kind: InvoiceKind, query: InvoiceListQuery) {
  const { cid, enabled } = useTenant();
  return useQuery({
    queryKey: qk.invoices(cid, kind, query),
    queryFn: () => api.listInvoices(kind, query),
    enabled,
    placeholderData: keepPreviousData,
  });
}

export function useInvoice(kind: InvoiceKind, id: string | undefined) {
  const { cid, enabled } = useTenant();
  return useQuery({
    queryKey: qk.invoice(cid, kind, id),
    queryFn: () => api.getInvoice(kind, id!),
    enabled: enabled && !!id,
  });
}

export function useSaveInvoice(kind: InvoiceKind) {
  const invalidate = useInvalidateTenant();
  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: InvoiceInput }) =>
      id ? api.updateInvoice(kind, id, input) : api.createInvoice(kind, input),
    onSuccess: invalidate,
  });
}

export function useDeleteInvoice(kind: InvoiceKind) {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: (id: string) => api.deleteInvoice(kind, id), onSuccess: invalidate });
}

/** Батлах/цуцлах нь журнал, тайлан, үлдэгдэл, тооцоо нийлсэн актад нөлөөлнө — tenant бүхэлдээ шинэчлэгдэнэ */
export function usePostInvoice(kind: InvoiceKind) {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: (id: string) => api.postInvoice(kind, id), onSuccess: invalidate });
}

export function useCancelInvoice(kind: InvoiceKind) {
  const invalidate = useInvalidateTenant();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: CancelInvoiceInput }) => api.cancelInvoice(kind, id, input),
    onSuccess: invalidate,
  });
}

export function useAllocations(query: AllocationListQuery | null) {
  const { cid, enabled } = useTenant();
  return useQuery({
    queryKey: ['tenant', cid, 'invoicing', 'allocations', query],
    queryFn: () => api.listAllocations(query!),
    enabled: enabled && !!query,
  });
}

export function useUnallocatedPayments(query: UnallocatedPaymentsQuery | null) {
  const { cid, enabled } = useTenant();
  return useQuery({
    queryKey: qk.unallocated(cid, query ?? { partnerId: '', kind: 'sales' }),
    queryFn: () => api.listUnallocatedPayments(query!),
    enabled: enabled && !!query,
  });
}

export function useCreateAllocation() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: (input: AllocationInput) => api.createAllocation(input), onSuccess: invalidate });
}

export function useDeleteAllocation() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: (id: string) => api.deleteAllocation(id), onSuccess: invalidate });
}

export function useDashboard(date: string) {
  const { cid, enabled } = useTenant();
  return useQuery({ queryKey: ['tenant', cid, 'dashboard', date] as const, queryFn: () => api.getDashboard(date), enabled, placeholderData: keepPreviousData });
}

export function useArapSummary(date: string) {
  const { cid, enabled } = useTenant();
  return useQuery({ queryKey: qk.arap(cid, 'summary', date), queryFn: () => api.getArapSummary(date), enabled, placeholderData: keepPreviousData });
}

export function useOpenItems(query: Partial<OpenItemQuery> & { side: PartnerLedger }) {
  const { cid, enabled } = useTenant();
  return useQuery({ queryKey: qk.arap(cid, 'items', query), queryFn: () => api.listOpenItems(query), enabled, placeholderData: keepPreviousData });
}

export function useOpenItem(lineId: string | null) {
  const { cid, enabled } = useTenant();
  return useQuery({ queryKey: qk.arap(cid, 'item', lineId), queryFn: () => api.getOpenItem(lineId!), enabled: enabled && !!lineId });
}

export function useSettlementCandidates(lineId: string | null) {
  const { cid, enabled } = useTenant();
  return useQuery({ queryKey: qk.arap(cid, 'candidates', lineId), queryFn: () => api.listSettlementCandidates(lineId!), enabled: enabled && !!lineId });
}

export function useCreateSettlement() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: (input: CreateSettlementInput) => api.createSettlement(input), onSuccess: invalidate });
}

export function useAutoSettle() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: (input: AutoSettleInput) => api.autoSettle(input), onSuccess: invalidate });
}

export function useDeleteSettlement() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: (id: string) => api.deleteSettlement(id), onSuccess: invalidate });
}

export function useAgingReport(query: AgingQuery | null) {
  const { cid, enabled } = useTenant();
  return useQuery({
    queryKey: qk.aging(cid, query ?? { kind: 'sales', asOf: '' }),
    queryFn: () => api.getAgingReport(query!),
    enabled: enabled && !!query,
    placeholderData: keepPreviousData,
  });
}

export function useStatementOfAccount(query: StatementQuery | null) {
  const { cid, enabled } = useTenant();
  return useQuery({
    queryKey: qk.statementOfAccount(cid, query ?? { partnerId: '', accountId: '', from: '', to: '' }),
    queryFn: () => api.getStatementOfAccount(query!),
    enabled: enabled && !!query,
    placeholderData: keepPreviousData,
  });
}

export function useVatRegister(query: VatRegisterQuery | null) {
  const { cid, enabled } = useTenant();
  return useQuery({
    queryKey: qk.vatRegister(cid, query ?? { year: 0, month: 0 }),
    queryFn: () => api.getVatRegister(query!),
    enabled: enabled && !!query,
    placeholderData: keepPreviousData,
  });
}

export function useTaxRates(code = 'VAT') {
  const { cid, enabled } = useTenant();
  return useQuery({
    queryKey: ['tenant', cid, 'invoicing', 'tax-rates', code],
    queryFn: () => api.listTaxRates(code),
    enabled,
    staleTime: 10 * 60_000,
  });
}

/* ---------------- e-barimt ---------------- */

export function useEbarimtSettings() {
  const { cid, enabled } = useTenant();
  return useQuery({ queryKey: qk.ebarimtSettings(cid), queryFn: () => api.getEbarimtSettings(), enabled });
}

export function useSaveEbarimtSettings() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: (input: EbarimtSettingsInput) => api.updateEbarimtSettings(input), onSuccess: invalidate });
}

export function useReceipts(query: ReceiptListQuery, enabledQuery = true) {
  const { cid, enabled } = useTenant();
  return useQuery({
    queryKey: qk.receipts(cid, query),
    queryFn: () => api.listReceipts(query),
    enabled: enabled && enabledQuery,
    placeholderData: keepPreviousData,
  });
}

export function useIssueReceipt() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: (input: IssueReceiptInput) => api.issueReceipt(input), onSuccess: invalidate });
}

export function useReturnReceipt() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: (id: string) => api.returnReceipt(id), onSuccess: invalidate });
}

export function useRetryReceipt() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: (id: string) => api.retryReceipt(id), onSuccess: invalidate });
}

export function useEbarimtStatus() {
  const { cid, enabled } = useTenant();
  return useQuery({ queryKey: qk.ebarimtStatus(cid), queryFn: () => api.getEbarimtStatus(), enabled, retry: false });
}

export function useSendEbarimtData() {
  const { cid } = useTenant();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.sendEbarimtData(),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.ebarimtStatus(cid) }),
  });
}

/* ---------------- 2FA ---------------- */

export function useMfaStatus() {
  const { status } = useSession();
  return useQuery({ queryKey: qk.mfaStatus(), queryFn: () => api.getMfaStatus(), enabled: status === 'authenticated' });
}

export function useSetupMfa() {
  return useMutation({ mutationFn: () => api.setupMfa() });
}

export function useEnableMfa() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: MfaCodeInput) => api.enableMfa(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.mfaStatus() }),
  });
}

export function useDisableMfa() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: MfaDisableInput) => api.disableMfa(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.mfaStatus() }),
  });
}

export function useRegenerateRecoveryCodes() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: MfaCodeInput) => api.regenerateRecoveryCodes(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.mfaStatus() }),
  });
}

/* ---------------- Гишүүд, урилга ---------------- */

export function useMembers(enabledFlag = true) {
  const { cid, enabled } = useTenant();
  return useQuery({ queryKey: qk.members(cid), queryFn: () => api.listMembers(), enabled: enabled && enabledFlag });
}

function useMembersMutation<TVars, TData>(fn: (v: TVars) => Promise<TData>) {
  const qc = useQueryClient();
  const { cid } = useTenant();
  return useMutation({ mutationFn: fn, onSuccess: () => qc.invalidateQueries({ queryKey: qk.members(cid) }) });
}

export const useCreateInvitation = () => useMembersMutation((input: CreateInvitationInput) => api.createInvitation(input));
export const useRevokeInvitation = () => useMembersMutation((id: string) => api.revokeInvitation(id));
export const useUpdateMemberRole = () =>
  useMembersMutation((v: { userId: string; role: CompanyRole }) => api.updateMemberRole(v.userId, v.role));
export const useRemoveMember = () => useMembersMutation((userId: string) => api.removeMember(userId));

export function useInvitationPreview(token: string | undefined) {
  const { status } = useSession();
  return useQuery({
    queryKey: qk.invitation(token ?? ''),
    queryFn: () => api.getInvitationPreview(token!),
    enabled: status === 'authenticated' && !!token,
    retry: false,
  });
}

/** Урилга хүлээн авна: компанийн жагсаалтыг шинэчилж, тухайн компанийг сонгоно */
export function useAcceptInvitation() {
  const qc = useQueryClient();
  const { user, selectCompany } = useSession();
  return useMutation({
    mutationFn: (token: string) => api.acceptInvitation(token),
    onSuccess: async (company) => {
      await qc.invalidateQueries({ queryKey: qk.companies(user?.id) });
      selectCompany(company.id);
    },
  });
}

/* ---------------- Үйлдлийн түүх ---------------- */

export function useAuditLog(q: AuditListQuery) {
  const { cid, enabled } = useTenant();
  return useQuery({ queryKey: qk.audit(cid, q), queryFn: () => api.listAuditLog(q), enabled, placeholderData: keepPreviousData });
}

/* ---------------- Нууц үг ---------------- */

export function useForgotPassword() {
  return useMutation({ mutationFn: (input: ForgotPasswordInput) => api.forgotPassword(input) });
}

export function useResetPassword() {
  return useMutation({ mutationFn: (input: ResetPasswordInput) => api.resetPassword(input) });
}

export function useChangePassword() {
  return useMutation({ mutationFn: (input: ChangePasswordInput) => api.changePassword(input) });
}

/* ---------------- Бараа материал (inventory) ---------------- */

const inv = (cid: string | null, ...rest: unknown[]) => ['tenant', cid, 'inventory', ...rest] as const;

export function useInventorySettings() {
  const { cid, enabled } = useTenant();
  return useQuery({ queryKey: inv(cid, 'settings'), queryFn: () => api.getInventorySettings(), enabled });
}

export function useSaveInventorySettings() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: (input: InventorySettingsInput) => api.updateInventorySettings(input), onSuccess: invalidate });
}

export function useWarehouses(includeInactive = false) {
  const { cid, enabled } = useTenant();
  return useQuery({ queryKey: inv(cid, 'warehouses', includeInactive), queryFn: () => api.listWarehouses(includeInactive), enabled });
}

export function useSaveWarehouse() {
  const invalidate = useInvalidateTenant();
  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: WarehouseInput }) => (id ? api.updateWarehouse(id, input) : api.createWarehouse(input)),
    onSuccess: invalidate,
  });
}

export function useItems(query: InventoryItemListQuery, opts: { enabled?: boolean } = {}) {
  const { cid, enabled } = useTenant();
  return useQuery({
    queryKey: inv(cid, 'items', 'list', query),
    queryFn: () => api.listItems(query),
    enabled: enabled && (opts.enabled ?? true),
    placeholderData: keepPreviousData,
  });
}

/** Бүх идэвхтэй бараа (хуудаслалтаар) — Excel-ээс буулгасан кодыг шийдвэрлэхэд */
export function useAllActiveItems() {
  const { cid, enabled } = useTenant();
  return useQuery({
    queryKey: inv(cid, 'items', 'all-active'),
    queryFn: async () => {
      const all: Item[] = [];
      for (let page = 1; page <= 100; page++) {
        const r = await api.listItems({ isActive: 'true', page, pageSize: 200 } as InventoryItemListQuery);
        all.push(...r.items);
        if (all.length >= r.total || r.items.length === 0) break;
      }
      return all;
    },
    enabled,
  });
}

export function useSaveItem() {
  const invalidate = useInvalidateTenant();
  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: ItemInput }) => (id ? api.updateItem(id, input) : api.createItem(input)),
    onSuccess: invalidate,
  });
}

export function useInventoryDocuments(query: InventoryDocListQuery) {
  const { cid, enabled } = useTenant();
  return useQuery({
    queryKey: inv(cid, 'documents', 'list', query),
    queryFn: () => api.listInventoryDocuments(query),
    enabled,
    placeholderData: keepPreviousData,
  });
}

export function useInventoryDocument(id: string | undefined) {
  const { cid, enabled } = useTenant();
  return useQuery({
    queryKey: inv(cid, 'documents', 'detail', id),
    queryFn: () => api.getInventoryDocument(id!),
    enabled: enabled && !!id,
  });
}

export function useSaveInventoryDocument() {
  const invalidate = useInvalidateTenant();
  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: InventoryDocumentInput }) =>
      id ? api.updateInventoryDocument(id, input) : api.createInventoryDocument(input),
    onSuccess: invalidate,
  });
}

export function useDeleteInventoryDocument() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: (id: string) => api.deleteInventoryDocument(id), onSuccess: invalidate });
}

/** Батлах, цуцлах нь хөдөлгөөн + журнал үүсгэдэг тул tenant бүхэлдээ шинэчлэгдэнэ */
export function usePostInventoryDocument() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: (id: string) => api.postInventoryDocument(id), onSuccess: invalidate });
}

export function useCancelInventoryDocument() {
  const invalidate = useInvalidateTenant();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: CancelInventoryDocumentInput }) => api.cancelInventoryDocument(id, input),
    onSuccess: invalidate,
  });
}

export function useInventoryOpening() {
  const { cid, enabled } = useTenant();
  return useQuery({ queryKey: inv(cid, 'opening'), queryFn: () => api.getInventoryOpening(), enabled });
}

export function useCreateInventoryOpening() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: (input: InventoryOpeningInput) => api.createInventoryOpening(input), onSuccess: invalidate });
}

export function useStockBalance(query: StockBalanceQuery) {
  const { cid, enabled } = useTenant();
  return useQuery({ queryKey: inv(cid, 'reports', 'balance', query), queryFn: () => api.getStockBalance(query), enabled, placeholderData: keepPreviousData });
}

export function useStockSummary(query: StockSummaryQuery) {
  const { cid, enabled } = useTenant();
  return useQuery({ queryKey: inv(cid, 'reports', 'summary', query), queryFn: () => api.getStockSummary(query), enabled, placeholderData: keepPreviousData });
}

export function useItemCard(query: ItemCardQuery | null) {
  const { cid, enabled } = useTenant();
  return useQuery({
    queryKey: inv(cid, 'reports', 'item-card', query),
    queryFn: () => api.getItemCard(query!),
    enabled: enabled && !!query,
  });
}

/* ---------------- Үндсэн хөрөнгө (fixed assets) ---------------- */

const fa = (cid: string | null, ...rest: unknown[]) => ['tenant', cid, 'fixed-assets', ...rest] as const;

export function useFixedAssetSettings() {
  const { cid, enabled } = useTenant();
  return useQuery({ queryKey: fa(cid, 'settings'), queryFn: () => api.getFixedAssetSettings(), enabled });
}

export function useSaveFixedAssetSettings() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: (input: FixedAssetSettingsInput) => api.updateFixedAssetSettings(input), onSuccess: invalidate });
}

export function useAssetCategories(includeInactive = false) {
  const { cid, enabled } = useTenant();
  return useQuery({ queryKey: fa(cid, 'categories', includeInactive), queryFn: () => api.listAssetCategories(includeInactive), enabled });
}

export function useSaveAssetCategory() {
  const invalidate = useInvalidateTenant();
  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: AssetCategoryInput }) =>
      id ? api.updateAssetCategory(id, input) : api.createAssetCategory(input),
    onSuccess: invalidate,
  });
}

export function useAssets(query: FixedAssetListQuery) {
  const { cid, enabled } = useTenant();
  return useQuery({ queryKey: fa(cid, 'assets', query), queryFn: () => api.listAssets(query), enabled, placeholderData: keepPreviousData });
}

export function useAsset(id: string | undefined) {
  const { cid, enabled } = useTenant();
  return useQuery({ queryKey: fa(cid, 'asset', id), queryFn: () => api.getAsset(id!), enabled: enabled && !!id });
}

export function useAssetSchedule(id: string | undefined, enabledExtra = true) {
  const { cid, enabled } = useTenant();
  return useQuery({ queryKey: fa(cid, 'schedule', id), queryFn: () => api.getAssetSchedule(id!), enabled: enabled && !!id && enabledExtra });
}

export function useSaveAsset() {
  const invalidate = useInvalidateTenant();
  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: AssetInput }) => (id ? api.updateAsset(id, input) : api.createAsset(input)),
    onSuccess: invalidate,
  });
}

export function useDeleteAsset() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: (id: string) => api.deleteAsset(id), onSuccess: invalidate });
}

export function useActivateAsset() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: ({ id, input }: { id: string; input: ActivateAssetInput }) => api.activateAsset(id, input), onSuccess: invalidate });
}

export function useDisposeAsset() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: ({ id, input }: { id: string; input: DisposeAssetInput }) => api.disposeAsset(id, input), onSuccess: invalidate });
}

export function useCancelAssetDisposal() {
  const invalidate = useInvalidateTenant();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: CancelDisposalInput }) => api.cancelAssetDisposal(id, input),
    onSuccess: invalidate,
  });
}

export function useDepreciationRuns() {
  const { cid, enabled } = useTenant();
  return useQuery({ queryKey: fa(cid, 'runs'), queryFn: () => api.listDepreciationRuns(), enabled });
}

export function useDepreciationRun(id: string | undefined) {
  const { cid, enabled } = useTenant();
  return useQuery({ queryKey: fa(cid, 'run', id), queryFn: () => api.getDepreciationRun(id!), enabled: enabled && !!id });
}

export function usePreviewDepreciationRun() {
  return useMutation({ mutationFn: (input: DepreciationRunInput) => api.previewDepreciationRun(input) });
}

export function useCreateDepreciationRun() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: (input: DepreciationRunInput) => api.createDepreciationRun(input), onSuccess: invalidate });
}

export function useCancelDepreciationRun() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: (id: string) => api.cancelDepreciationRun(id), onSuccess: invalidate });
}

export function useAssetRegister(query: AssetRegisterQuery) {
  const { cid, enabled } = useTenant();
  return useQuery({ queryKey: fa(cid, 'reports', 'register', query), queryFn: () => api.getAssetRegister(query), enabled, placeholderData: keepPreviousData });
}

export function useAssetDepreciationReport(query: DepreciationReportQuery) {
  const { cid, enabled } = useTenant();
  return useQuery({
    queryKey: fa(cid, 'reports', 'depreciation', query),
    queryFn: () => api.getAssetDepreciationReport(query),
    enabled,
    placeholderData: keepPreviousData,
  });
}

/* ---------------- Цалин (payroll) ---------------- */

const pr = (cid: string | null, ...rest: unknown[]) => ['tenant', cid, 'payroll', ...rest] as const;

export function usePayrollParameters() {
  const { cid, enabled } = useTenant();
  return useQuery({ queryKey: pr(cid, 'parameters'), queryFn: () => api.getPayrollParameters(), enabled });
}

export function usePayrollSettings() {
  const { cid, enabled } = useTenant();
  return useQuery({ queryKey: pr(cid, 'settings'), queryFn: () => api.getPayrollSettings(), enabled });
}

export function useSavePayrollSettings() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: (input: PayrollSettingsInput) => api.updatePayrollSettings(input), onSuccess: invalidate });
}

export function useEmployees(query: PayrollEmployeeListQuery) {
  const { cid, enabled } = useTenant();
  return useQuery({ queryKey: pr(cid, 'employees', query), queryFn: () => api.listEmployees(query), enabled, placeholderData: keepPreviousData });
}

export function useSaveEmployee() {
  const invalidate = useInvalidateTenant();
  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: EmployeeInput }) => (id ? api.updateEmployee(id, input) : api.createEmployee(input)),
    onSuccess: invalidate,
  });
}

export function useInsuredTypes() {
  const { cid, enabled } = useTenant();
  return useQuery({ queryKey: pr(cid, 'insured-types'), queryFn: () => api.listInsuredTypes(), enabled, staleTime: 5 * 60_000 });
}

export function useOrgUnits(includeInactive = false) {
  const { cid, enabled } = useTenant();
  return useQuery({ queryKey: pr(cid, 'org-units', includeInactive), queryFn: () => api.listOrgUnits({ includeInactive }), enabled });
}

export function useSaveOrgUnit() {
  const invalidate = useInvalidateTenant();
  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: OrgUnitInput }) => (id ? api.updateOrgUnit(id, input) : api.createOrgUnit(input)),
    onSuccess: invalidate,
  });
}

export function usePayrollRuns() {
  const { cid, enabled } = useTenant();
  return useQuery({ queryKey: pr(cid, 'runs'), queryFn: () => api.listPayrollRuns(), enabled });
}

export function usePayrollRun(id: string | undefined) {
  const { cid, enabled } = useTenant();
  return useQuery({ queryKey: pr(cid, 'run', id), queryFn: () => api.getPayrollRun(id!), enabled: enabled && !!id });
}

export function useCreatePayrollRun() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: (input: CreatePayrollRunInput) => api.createPayrollRun(input), onSuccess: invalidate });
}

export function useUpdatePayrollLine() {
  const invalidate = useInvalidateTenant();
  return useMutation({
    mutationFn: ({ runId, lineId, input }: { runId: string; lineId: string; input: PayrollLineInput }) => api.updatePayrollLine(runId, lineId, input),
    onSuccess: invalidate,
  });
}

export function useRefreshPayrollRun() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: (id: string) => api.refreshPayrollRun(id), onSuccess: invalidate });
}

export function useDeletePayrollRun() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: (id: string) => api.deletePayrollRun(id), onSuccess: invalidate });
}

export function usePostPayrollRun() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: (id: string) => api.postPayrollRun(id), onSuccess: invalidate });
}

export function useCancelPayrollRun() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: (id: string) => api.cancelPayrollRun(id), onSuccess: invalidate });
}

export function usePayrollAdvances(query: PayrollAdvancesQuery) {
  const { cid, enabled } = useTenant();
  return useQuery({ queryKey: pr(cid, 'advances', 'list', query), queryFn: () => api.listPayrollAdvances(query), enabled, placeholderData: keepPreviousData });
}

export function usePayrollAdvance(id: string | undefined) {
  const { cid, enabled } = useTenant();
  return useQuery({ queryKey: pr(cid, 'advances', 'detail', id), queryFn: () => api.getPayrollAdvance(id!), enabled: enabled && !!id });
}

/** Амжилттай бол tenant-ын бүх query (ноорог run-ийн мөрүүд орно) дахин ачаална */
export function useCreatePayrollAdvance() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: (input: PayrollAdvanceInput) => api.createPayrollAdvance(input), onSuccess: invalidate });
}

export function useCancelPayrollAdvance() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: ({ id, input }: { id: string; input?: CancelPayrollAdvanceInput }) => api.cancelPayrollAdvance(id, input), onSuccess: invalidate });
}

export function usePayslip(runId: string | undefined, employeeId: string | undefined) {
  const { cid, enabled } = useTenant();
  return useQuery({ queryKey: pr(cid, 'payslip', runId, employeeId), queryFn: () => api.getPayslip(runId!, employeeId!), enabled: enabled && !!runId && !!employeeId });
}

export function useAverageWage(employeeId: string, year: number, month: number, enabledExtra = true) {
  const { cid, enabled } = useTenant();
  return useQuery({ queryKey: pr(cid, 'average-wage', employeeId, year, month), queryFn: () => api.getAverageWage(employeeId, year, month), enabled: enabled && enabledExtra });
}

export function useAnnualPayroll(year: number) {
  const { cid, enabled } = useTenant();
  return useQuery({ queryKey: pr(cid, 'annual', year), queryFn: () => api.getAnnualPayrollReport(year), enabled, placeholderData: keepPreviousData });
}

/* ---------------- Iteration 11b: хаалт ---------------- */

export function usePeriodCloseChecklist(periodId: string | undefined) {
  const { cid, enabled } = useTenant();
  return useQuery({
    queryKey: ['tenant', cid, 'closing', 'checklist', periodId] as const,
    queryFn: () => api.getPeriodCloseChecklist(periodId!),
    enabled: enabled && !!periodId,
  });
}

export function useYearEndClose(fiscalYear: number) {
  const { cid, enabled } = useTenant();
  return useQuery({
    queryKey: ['tenant', cid, 'closing', 'year', fiscalYear] as const,
    queryFn: () => api.getYearEndClose(fiscalYear),
    enabled,
    retry: false,
  });
}

export function useRunYearEndClose() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: (input: YearEndCloseInput) => api.yearEndClose(input), onSuccess: invalidate });
}

export function useCancelYearEndClose() {
  const invalidate = useInvalidateTenant();
  return useMutation({ mutationFn: (fiscalYear: number) => api.cancelYearEndClose(fiscalYear), onSuccess: invalidate });
}

/* ---------------- Платформын админ ---------------- */

/** /auth/me — isPlatformAdmin, mfaEnabled (админ цэс, guard) */
export function useMe() {
  const { status } = useSession();
  return useQuery({ queryKey: ['me'] as const, queryFn: () => api.me(), enabled: status === 'authenticated', staleTime: 60_000 });
}

export function useAdminOverview() {
  return useQuery({ queryKey: ['admin', 'overview'] as const, queryFn: () => api.adminOverview() });
}

export function useAdminCompanies(q: Partial<AdminCompanyQuery>) {
  return useQuery({ queryKey: ['admin', 'companies', 'list', q] as const, queryFn: () => api.adminListCompanies(q), placeholderData: keepPreviousData });
}

export function useAdminCompany(id: string | undefined) {
  return useQuery({ queryKey: ['admin', 'companies', 'detail', id] as const, queryFn: () => api.adminGetCompany(id!), enabled: !!id });
}

function useAdminCompanyMutation<I>(fn: (id: string, input: I) => Promise<AdminCompanyDetail>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: I }) => fn(id, input),
    onSuccess: (detail, { id }) => {
      qc.setQueryData(['admin', 'companies', 'detail', id], detail);
      void qc.invalidateQueries({ queryKey: ['admin', 'companies', 'list'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'overview'] });
    },
  });
}
export const useAdminExtend = () => useAdminCompanyMutation<AdminExtendInput>((id, i) => api.adminExtend(id, i));
export const useAdminChangePlan = () => useAdminCompanyMutation<AdminChangePlanInput>((id, i) => api.adminChangePlan(id, i));
export const useAdminManualPayment = () => useAdminCompanyMutation<AdminManualPaymentInput>((id, i) => api.adminManualPayment(id, i));

export function useAdminUsers(q: Partial<AdminUserQuery>) {
  return useQuery({ queryKey: ['admin', 'users', q] as const, queryFn: () => api.adminListUsers(q), placeholderData: keepPreviousData });
}

export function useAdminUserAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'deactivate' | 'activate' | 'reset-mfa' }) =>
      action === 'deactivate' ? api.adminDeactivateUser(id) : action === 'activate' ? api.adminActivateUser(id) : api.adminResetMfa(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin'] }),
  });
}
