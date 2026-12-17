import { COMPANY_HEADER, InvoiceKindPath, isMfaChallenge, type AuthResponse, type LoginResponse } from '@sanhuu/shared';
import type { ApiClient } from './client';
import { ApiRequestError, createApiError, defaultMessageForStatus, isModuleNotInPlan, isPaymentRequired } from './errors';
import { companyStore, sessionEvents, subscriptionEvents, tokenStore } from './session';

type Query = Record<string, string | number | undefined | null>;

type RequestOptions = {
  body?: unknown;
  query?: Query;
  /** X-Company-Id header илгээх эсэх (ledger endpoint-ууд) */
  tenant?: boolean;
  /** 401 үед refresh хийж нэг удаа дахин оролдох эсэх */
  retryOn401?: boolean;
};

function buildUrl(base: string, path: string, query?: Query): string {
  const url = `${base}${path}`;
  if (!query) return url;
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== null && v !== '') params.set(k, String(v));
  }
  const qs = params.toString();
  return qs ? `${url}?${qs}` : url;
}

async function toApiError(res: Response): Promise<ApiRequestError> {
  let message: string | string[] = defaultMessageForStatus(res.status);
  let code: string | undefined;
  let body: unknown;
  try {
    const data: unknown = await res.json();
    body = data;
    if (data && typeof data === 'object' && 'error' in data && typeof (data as { error: unknown }).error === 'string') {
      code = (data as { error: string }).error;
    }
    if (data && typeof data === 'object' && 'message' in data) {
      const m = (data as { message: unknown }).message;
      if (typeof m === 'string' && m) message = m;
      else if (Array.isArray(m)) {
        const list = m.filter((x): x is string => typeof x === 'string' && x !== '');
        if (list.length) message = list;
      }
    }
  } catch {
    /* JSON биш хариу */
  }
  const err = createApiError(res.status, message, code);
  err.body = body;
  return err;
}

export function createHttpApi(baseUrl = '/api'): ApiClient {
  let refreshing: Promise<AuthResponse> | null = null;

  async function rawFetch(method: string, path: string, opts: RequestOptions): Promise<Response> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    const token = tokenStore.get();
    if (token) headers.Authorization = `Bearer ${token}`;
    if (opts.tenant) {
      const companyId = companyStore.get();
      if (companyId) headers[COMPANY_HEADER] = companyId;
    }
    try {
      return await fetch(buildUrl(baseUrl, path, opts.query), {
        method,
        headers,
        credentials: 'include',
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      });
    } catch {
      throw new ApiRequestError(0, defaultMessageForStatus(0));
    }
  }

  /** Зэрэг ирсэн 401-үүдэд refresh-ийг нэг л удаа дуудна (refresh token rotation-д чухал) */
  function refreshOnce(): Promise<AuthResponse> {
    if (!refreshing) {
      refreshing = (async () => {
        const res = await rawFetch('POST', '/auth/refresh', {});
        if (!res.ok) throw await toApiError(res);
        const data = (await res.json()) as AuthResponse;
        tokenStore.set(data.accessToken);
        return data;
      })().finally(() => {
        refreshing = null;
      });
    }
    return refreshing;
  }

  async function request<T>(method: string, path: string, opts: RequestOptions = {}): Promise<T> {
    const retryOn401 = opts.retryOn401 ?? true;
    let res = await rawFetch(method, path, opts);
    if (res.status === 401 && retryOn401) {
      try {
        await refreshOnce();
      } catch {
        tokenStore.set(null);
        sessionEvents.emitUnauthorized();
        throw new ApiRequestError(401, 'Нэвтрэх хугацаа дууссан байна. Дахин нэвтэрнэ үү.');
      }
      res = await rawFetch(method, path, opts);
    }
    if (!res.ok) {
      const err = await toApiError(res);
      if (isPaymentRequired(err)) subscriptionEvents.emitPaymentRequired();
      if (isModuleNotInPlan(err)) subscriptionEvents.emitModuleNotInPlan(err.message);
      throw err;
    }
    if (res.status === 204) return undefined as T;
    const text = await res.text();
    return (text ? JSON.parse(text) : undefined) as T;
  }

  const tenant = { tenant: true } as const;
  const enc = encodeURIComponent;

  return {
    // Auth
    async register(input) {
      const data = await request<AuthResponse>('POST', '/auth/register', { body: input, retryOn401: false });
      tokenStore.set(data.accessToken);
      return data;
    },
    async login(input) {
      const data = await request<LoginResponse>('POST', '/auth/login', { body: input, retryOn401: false });
      if (!isMfaChallenge(data)) tokenStore.set(data.accessToken);
      return data;
    },
    async loginMfa(input) {
      const data = await request<AuthResponse>('POST', '/auth/login/mfa', { body: input, retryOn401: false });
      tokenStore.set(data.accessToken);
      return data;
    },
    getMfaStatus: () => request('GET', '/auth/mfa'),
    setupMfa: () => request('POST', '/auth/mfa/setup'),
    enableMfa: (input) => request('POST', '/auth/mfa/enable', { body: input, retryOn401: false }),
    disableMfa: (input) => request('POST', '/auth/mfa/disable', { body: input, retryOn401: false }),
    regenerateRecoveryCodes: (input) => request('POST', '/auth/mfa/recovery-codes', { body: input, retryOn401: false }),
    forgotPassword: (input) => request('POST', '/auth/password/forgot', { body: input, retryOn401: false }),
    resetPassword: (input) => request('POST', '/auth/password/reset', { body: input, retryOn401: false }),
    changePassword: (input) => request('POST', '/auth/password/change', { body: input, retryOn401: false }),
    refresh: () => refreshOnce(),
    async logout() {
      try {
        await request<void>('POST', '/auth/logout', { retryOn401: false });
      } finally {
        tokenStore.set(null);
      }
    },
    me: () => request('GET', '/auth/me'),

    // Companies
    listCompanies: () => request('GET', '/companies'),
    createCompany: (input) => request('POST', '/companies', { body: input }),
    getCompany: (id) => request('GET', `/companies/${enc(id)}`),

    // Accounts
    listAccounts: () => request('GET', '/ledger/accounts', tenant),
    createAccount: (input) => request('POST', '/ledger/accounts', { ...tenant, body: input }),
    updateAccount: (id, input) => request('PATCH', `/ledger/accounts/${enc(id)}`, { ...tenant, body: input }),

    // Periods
    listPeriods: (year) => request('GET', '/ledger/periods', { ...tenant, query: { year } }),
    closePeriod: (id) => request('POST', `/ledger/periods/${enc(id)}/close`, tenant),
    reopenPeriod: (id) => request('POST', `/ledger/periods/${enc(id)}/reopen`, tenant),

    // Iteration 11: ханш, ханшийн тэгшитгэл
    listExchangeRates: (q) => request('GET', '/ledger/exchange-rates', { ...tenant, query: { ...q } }),
    upsertExchangeRates: (input) => request('PUT', '/ledger/exchange-rates', { ...tenant, body: input }),
    deleteExchangeRate: (id) => request('DELETE', `/ledger/exchange-rates/${enc(id)}`, tenant),
    getEffectiveRate: (currency, date) => request('GET', '/ledger/exchange-rates/effective', { ...tenant, query: { currency, date } }),
    getFxRevaluation: (periodId) => request('GET', '/ledger/fx-revaluation', { ...tenant, query: { periodId } }),
    postFxRevaluation: (input) => request('POST', '/ledger/fx-revaluation', { ...tenant, body: input }),
    cancelFxRevaluation: (entryId) => request('POST', `/ledger/fx-revaluation/${enc(entryId)}/cancel`, tenant),

    // Iteration 11b: хаалт
    getPeriodCloseChecklist: (periodId) => request('GET', `/ledger/periods/${enc(periodId)}/close-checklist`, tenant),
    getYearEndClose: (fiscalYear) => request('GET', '/ledger/year-end-close', { ...tenant, query: { fiscalYear } }),
    yearEndClose: (input) => request('POST', '/ledger/year-end-close', { ...tenant, body: input }),
    cancelYearEndClose: (fiscalYear) => request('POST', '/ledger/year-end-close/cancel', { ...tenant, body: { fiscalYear } }),
    createFiscalYear: (input) => request('POST', '/ledger/periods/years', { ...tenant, body: input }),

    // Journal entries
    listJournalEntries: (q) => request('GET', '/ledger/journal-entries', { ...tenant, query: q }),
    createJournalEntry: (input) => request('POST', '/ledger/journal-entries', { ...tenant, body: input }),
    getJournalEntry: (id) => request('GET', `/ledger/journal-entries/${enc(id)}`, tenant),
    updateJournalEntry: (id, input) =>
      request('PUT', `/ledger/journal-entries/${enc(id)}`, { ...tenant, body: input }),
    deleteJournalEntry: (id) => request('DELETE', `/ledger/journal-entries/${enc(id)}`, tenant),
    postJournalEntry: (id) => request('POST', `/ledger/journal-entries/${enc(id)}/post`, tenant),
    listRecurringEntries: (includeInactive) =>
      request('GET', '/ledger/recurring-entries', { ...tenant, query: includeInactive ? { includeInactive: 'true' } : undefined }),
    createRecurringEntry: (input) => request('POST', '/ledger/recurring-entries', { ...tenant, body: input }),
    getRecurringEntry: (id) => request('GET', `/ledger/recurring-entries/${enc(id)}`, tenant),
    updateRecurringEntry: (id, input) => request('PUT', `/ledger/recurring-entries/${enc(id)}`, { ...tenant, body: input }),
    deleteRecurringEntry: (id) => request('DELETE', `/ledger/recurring-entries/${enc(id)}`, tenant),
    listRecurringDue: (asOf) => request('GET', '/ledger/recurring-entries/due', { ...tenant, query: asOf ? { asOf } : undefined }),
    generateRecurringEntries: (input) => request('POST', '/ledger/recurring-entries/generate', { ...tenant, body: input }),
    reverseJournalEntry: (id, input) =>
      request('POST', `/ledger/journal-entries/${enc(id)}/reverse`, { ...tenant, body: input }),

    // Reports
    getTrialBalance: (range) => request('GET', '/ledger/reports/trial-balance', { ...tenant, query: range }),
    getGeneralLedger: (p) => request('GET', '/ledger/reports/general-ledger', { ...tenant, query: p }),
    getPartnerBalances: (p) => request('GET', '/ledger/reports/partner-balances', { ...tenant, query: p }),

    // Partners
    listPartners: (q) => request('GET', '/partners', { ...tenant, query: q }),
    createPartner: (input) => request('POST', '/partners', { ...tenant, body: input }),
    getPartner: (id) => request('GET', `/partners/${enc(id)}`, tenant),
    updatePartner: (id, input) => request('PATCH', `/partners/${enc(id)}`, { ...tenant, body: input }),
    lookupRegistry: (regNo) => request('GET', '/partners/lookup', { ...tenant, query: { regNo } }),

    // Treasury: accounts
    listCashBankAccounts: () => request('GET', '/treasury/accounts', tenant),
    createCashBankAccount: (input) => request('POST', '/treasury/accounts', { ...tenant, body: input }),
    updateCashBankAccount: (id, input) => request('PATCH', `/treasury/accounts/${enc(id)}`, { ...tenant, body: input }),
    getCashBook: (id, range) => request('GET', `/treasury/accounts/${enc(id)}/book`, { ...tenant, query: range }),

    // Treasury: templates
    listTransactionTemplates: () => request('GET', '/treasury/templates', tenant),
    createTransactionTemplate: (input) => request('POST', '/treasury/templates', { ...tenant, body: input }),
    updateTransactionTemplate: (id, input) =>
      request('PATCH', `/treasury/templates/${enc(id)}`, { ...tenant, body: input }),

    // Treasury: bank statements
    getImportProfile: (id) => request('GET', `/treasury/accounts/${enc(id)}/import-profile`, tenant),
    saveImportProfile: (id, p) => request('PUT', `/treasury/accounts/${enc(id)}/import-profile`, { ...tenant, body: p }),
    importData: (kind, body, dryRun) => request('POST', `/import/${enc(kind)}`, { ...tenant, body, query: { dryRun: String(dryRun) } }),
    importBankStatement: (input) => request('POST', '/treasury/bank-statements/import', { ...tenant, body: input }),
    listBankStatementImports: (id) => request('GET', '/treasury/bank-statements/imports', { ...tenant, query: { cashBankAccountId: id } }),
    listBankStatementLines: (q) => request('GET', '/treasury/bank-statements/lines', { ...tenant, query: q }),
    postBankStatementLine: (id, input) => request('POST', `/treasury/bank-statements/lines/${enc(id)}/post`, { ...tenant, body: input }),
    ignoreBankStatementLine: (id) => request('POST', `/treasury/bank-statements/lines/${enc(id)}/ignore`, tenant),
    restoreBankStatementLine: (id) => request('POST', `/treasury/bank-statements/lines/${enc(id)}/restore`, tenant),
    postSuggestedBankLines: (ids) => request('POST', '/treasury/bank-statements/lines/post-suggested', { ...tenant, body: { ids } }),
    listBankRules: () => request('GET', '/treasury/bank-rules', tenant),
    createBankRule: (input) => request('POST', '/treasury/bank-rules', { ...tenant, body: input }),
    updateBankRule: (id, input) => request('PUT', `/treasury/bank-rules/${enc(id)}`, { ...tenant, body: input }),
    deleteBankRule: (id) => request('DELETE', `/treasury/bank-rules/${enc(id)}`, tenant),

    // Treasury: documents
    listCashDocuments: (q) => request('GET', '/treasury/documents', { ...tenant, query: q }),
    createCashDocument: (input) => request('POST', '/treasury/documents', { ...tenant, body: input }),
    getCashDocument: (id) => request('GET', `/treasury/documents/${enc(id)}`, tenant),
    updateCashDocument: (id, input) => request('PUT', `/treasury/documents/${enc(id)}`, { ...tenant, body: input }),
    deleteCashDocument: (id) => request('DELETE', `/treasury/documents/${enc(id)}`, tenant),
    postCashDocument: (id) => request('POST', `/treasury/documents/${enc(id)}/post`, tenant),
    cancelCashDocument: (id, input) =>
      request('POST', `/treasury/documents/${enc(id)}/cancel`, { ...tenant, body: input }),

    // Treasury: transfers
    createTransfer: (input) => request('POST', '/treasury/transfers', { ...tenant, body: input }),
    reverseTransfer: (entryId, input) =>
      request('POST', `/treasury/transfers/${enc(entryId)}/reverse`, { ...tenant, body: input }),

    // Platform admin
    adminOverview: () => request('GET', '/admin/overview'),
    adminListCompanies: (q) => request('GET', '/admin/companies', { query: { ...q } }),
    adminGetCompany: (id) => request('GET', `/admin/companies/${enc(id)}`),
    adminExtend: (id, input) => request('POST', `/admin/companies/${enc(id)}/extend`, { body: input }),
    adminChangePlan: (id, input) => request('POST', `/admin/companies/${enc(id)}/plan`, { body: input }),
    adminManualPayment: (id, input) => request('POST', `/admin/companies/${enc(id)}/manual-payment`, { body: input }),
    adminListUsers: (q) => request('GET', '/admin/users', { query: { ...q } }),
    adminDeactivateUser: (id) => request('POST', `/admin/users/${enc(id)}/deactivate`),
    adminActivateUser: (id) => request('POST', `/admin/users/${enc(id)}/activate`),
    adminResetMfa: (id) => request('POST', `/admin/users/${enc(id)}/reset-mfa`),

    // Billing
    listBillingPlans: () => request('GET', '/billing/plans'),
    getSubscription: () => request('GET', '/billing/subscription', tenant),
    checkout: (input) => request('POST', '/billing/checkout', { ...tenant, body: input }),
    listBillingInvoices: () => request('GET', '/billing/invoices', tenant),
    getBillingInvoiceStatus: (id) => request('GET', `/billing/invoices/${enc(id)}/status`, tenant),

    // Statements
    getFinancialPosition: (q) => request('GET', '/statements/financial-position', { ...tenant, query: q }),
    getIncomeStatement: (q) => request('GET', '/statements/income', { ...tenant, query: q }),
    getCashFlow: (q) => request('GET', '/statements/cash-flow', { ...tenant, query: q }),
    getEquityChanges: (q) => request('GET', '/statements/equity-changes', { ...tenant, query: q }),
    getAccountMapping: () => request('GET', '/statements/account-mapping', tenant),
    updateAccountMapping: (accountId, input) =>
      request('PUT', `/statements/account-mapping/${enc(accountId)}`, { ...tenant, body: input }),
    getOpeningBalances: () => request('GET', '/statements/opening-balances', tenant),
    saveOpeningBalances: (input) => request('PUT', '/statements/opening-balances', { ...tenant, body: input }),

    // Invoicing
    getInvoicingSettings: () => request('GET', '/invoicing/settings', tenant),
    updateInvoicingSettings: (input) => request('PUT', '/invoicing/settings', { ...tenant, body: input }),
    listTaxRates: (code) => request('GET', '/invoicing/tax-rates', { ...tenant, query: { code } }),
    listInvoices: (kind, q) => request('GET', `/invoicing/${InvoiceKindPath[kind]}`, { ...tenant, query: q }),
    createInvoice: (kind, input) => request('POST', `/invoicing/${InvoiceKindPath[kind]}`, { ...tenant, body: input }),
    getInvoice: (kind, id) => request('GET', `/invoicing/${InvoiceKindPath[kind]}/${enc(id)}`, tenant),
    updateInvoice: (kind, id, input) =>
      request('PUT', `/invoicing/${InvoiceKindPath[kind]}/${enc(id)}`, { ...tenant, body: input }),
    deleteInvoice: (kind, id) => request('DELETE', `/invoicing/${InvoiceKindPath[kind]}/${enc(id)}`, tenant),
    postInvoice: (kind, id) => request('POST', `/invoicing/${InvoiceKindPath[kind]}/${enc(id)}/post`, tenant),
    cancelInvoice: (kind, id, input) =>
      request('POST', `/invoicing/${InvoiceKindPath[kind]}/${enc(id)}/cancel`, { ...tenant, body: input }),
    listAllocations: (q) => request('GET', '/invoicing/allocations', { ...tenant, query: q }),
    createAllocation: (input) => request('POST', '/invoicing/allocations', { ...tenant, body: input }),
    deleteAllocation: (id) => request('DELETE', `/invoicing/allocations/${enc(id)}`, tenant),
    listUnallocatedPayments: (q) => request('GET', '/invoicing/unallocated-payments', { ...tenant, query: q }),
    // tenant: false — X-Company-Id илгээхгүй (хэрэглэгчийн бүх компанийг хамарна)
    getCompaniesOverview: (date) => request('GET', '/companies/overview', { query: date ? { date } : undefined }),
    getDashboard: (date) => request('GET', '/dashboard', { ...tenant, query: date ? { date } : undefined }),
    getArapSummary: (date) => request('GET', '/arap/summary', { ...tenant, query: date ? { date } : undefined }),
    listOpenItems: (q) => request('GET', '/arap/items', { ...tenant, query: q }),
    getOpenItem: (id) => request('GET', `/arap/items/${enc(id)}`, tenant),
    listSettlementCandidates: (id) => request('GET', `/arap/items/${enc(id)}/candidates`, tenant),
    createSettlement: (input) => request('POST', '/arap/settlements', { ...tenant, body: input }),
    autoSettle: (input) => request('POST', '/arap/settlements/auto', { ...tenant, body: input }),
    deleteSettlement: (id) => request('DELETE', `/arap/settlements/${enc(id)}`, tenant),
    getAgingReport: (q) => request('GET', '/invoicing/reports/aging', { ...tenant, query: q }),
    getStatementOfAccount: (q) => request('GET', '/invoicing/reports/statement', { ...tenant, query: q }),
    getVatRegister: (q) => request('GET', '/invoicing/reports/vat-register', { ...tenant, query: q }),

    // e-barimt
    getEbarimtSettings: () => request('GET', '/ebarimt/settings', tenant),
    updateEbarimtSettings: (input) => request('PUT', '/ebarimt/settings', { ...tenant, body: input }),
    listReceipts: (q) => request('GET', '/ebarimt/receipts', { ...tenant, query: q }),
    getReceipt: (id) => request('GET', `/ebarimt/receipts/${enc(id)}`, tenant),
    issueReceipt: (input) => request('POST', '/ebarimt/receipts', { ...tenant, body: input }),
    returnReceipt: (id) => request('POST', `/ebarimt/receipts/${enc(id)}/return`, tenant),
    retryReceipt: (id) => request('POST', `/ebarimt/receipts/${enc(id)}/retry`, tenant),
    getEbarimtStatus: () => request('GET', '/ebarimt/status', tenant),
    sendEbarimtData: () => request('POST', '/ebarimt/send-data', tenant),

    // Fixed assets
    getFixedAssetSettings: () => request('GET', '/fixed-assets/settings', tenant),
    updateFixedAssetSettings: (input) => request('PUT', '/fixed-assets/settings', { ...tenant, body: input }),
    listAssetCategories: (includeInactive) =>
      request('GET', '/fixed-assets/categories', { ...tenant, query: { includeInactive: includeInactive ? 'true' : undefined } }),
    createAssetCategory: (input) => request('POST', '/fixed-assets/categories', { ...tenant, body: input }),
    updateAssetCategory: (id, input) => request('PUT', `/fixed-assets/categories/${enc(id)}`, { ...tenant, body: input }),
    listAssets: (q) => request('GET', '/fixed-assets/assets', { ...tenant, query: q }),
    createAsset: (input) => request('POST', '/fixed-assets/assets', { ...tenant, body: input }),
    getAsset: (id) => request('GET', `/fixed-assets/assets/${enc(id)}`, tenant),
    updateAsset: (id, input) => request('PUT', `/fixed-assets/assets/${enc(id)}`, { ...tenant, body: input }),
    deleteAsset: (id) => request('DELETE', `/fixed-assets/assets/${enc(id)}`, tenant),
    activateAsset: (id, input) => request('POST', `/fixed-assets/assets/${enc(id)}/activate`, { ...tenant, body: input }),
    disposeAsset: (id, input) => request('POST', `/fixed-assets/assets/${enc(id)}/dispose`, { ...tenant, body: input }),
    cancelAssetDisposal: (id, input) => request('POST', `/fixed-assets/assets/${enc(id)}/cancel-disposal`, { ...tenant, body: input }),
    getAssetSchedule: (id) => request('GET', `/fixed-assets/assets/${enc(id)}/schedule`, tenant),
    listDepreciationRuns: () => request('GET', '/fixed-assets/depreciation-runs', tenant),
    previewDepreciationRun: (input) => request('POST', '/fixed-assets/depreciation-runs/preview', { ...tenant, body: input }),
    createDepreciationRun: (input) => request('POST', '/fixed-assets/depreciation-runs', { ...tenant, body: input }),
    getDepreciationRun: (id) => request('GET', `/fixed-assets/depreciation-runs/${enc(id)}`, tenant),
    cancelDepreciationRun: (id) => request('POST', `/fixed-assets/depreciation-runs/${enc(id)}/cancel`, tenant),
    getAssetRegister: (q) => request('GET', '/fixed-assets/reports/register', { ...tenant, query: q }),
    getAssetDepreciationReport: (q) => request('GET', '/fixed-assets/reports/depreciation', { ...tenant, query: q }),

    getPayrollParameters: (date) => request('GET', '/payroll/parameters', { ...tenant, query: { date } }),
    getPayrollSettings: () => request('GET', '/payroll/settings', tenant),
    updatePayrollSettings: (input) => request('PUT', '/payroll/settings', { ...tenant, body: input }),
    listEmployees: (q) => request('GET', '/payroll/employees', { ...tenant, query: q }),
    createEmployee: (input) => request('POST', '/payroll/employees', { ...tenant, body: input }),
    getEmployee: (id) => request('GET', `/payroll/employees/${enc(id)}`, tenant),
    updateEmployee: (id, input) => request('PUT', `/payroll/employees/${enc(id)}`, { ...tenant, body: input }),
    listPayrollRuns: () => request('GET', '/payroll/runs', tenant),
    createPayrollRun: (input) => request('POST', '/payroll/runs', { ...tenant, body: input }),
    getPayrollRun: (id) => request('GET', `/payroll/runs/${enc(id)}`, tenant),
    listPayrollAdvances: (q) => request('GET', '/payroll/advances', { ...tenant, query: q }),
    createPayrollAdvance: (input) => request('POST', '/payroll/advances', { ...tenant, body: input }),
    getPayrollAdvance: (id) => request('GET', `/payroll/advances/${enc(id)}`, tenant),
    cancelPayrollAdvance: (id, input) => request('POST', `/payroll/advances/${enc(id)}/cancel`, { ...tenant, body: input ?? {} }),
    updatePayrollLine: (id, lineId, input) => request('PUT', `/payroll/runs/${enc(id)}/lines/${enc(lineId)}`, { ...tenant, body: input }),
    refreshPayrollRun: (id) => request('POST', `/payroll/runs/${enc(id)}/refresh`, tenant),
    deletePayrollRun: (id) => request('DELETE', `/payroll/runs/${enc(id)}`, tenant),
    postPayrollRun: (id) => request('POST', `/payroll/runs/${enc(id)}/post`, tenant),
    cancelPayrollRun: (id) => request('POST', `/payroll/runs/${enc(id)}/cancel`, tenant),
    getPayslip: (id, employeeId) => request('GET', `/payroll/runs/${enc(id)}/payslips/${enc(employeeId)}`, tenant),
    getAverageWage: (employeeId, year, month) => request('GET', `/payroll/employees/${enc(employeeId)}/average-wage`, { ...tenant, query: { year, month } }),
    listInsuredTypes: (date) => request('GET', '/payroll/insured-types', { ...tenant, query: { date } }),
    listOrgUnits: (q) => request('GET', '/payroll/org-units', { ...tenant, query: { kind: q?.kind, includeInactive: q?.includeInactive === undefined ? undefined : String(q.includeInactive) } }),
    createOrgUnit: (input) => request('POST', '/payroll/org-units', { ...tenant, body: input }),
    updateOrgUnit: (id, input) => request('PUT', `/payroll/org-units/${enc(id)}`, { ...tenant, body: input }),
    getAnnualPayrollReport: (year) => request('GET', '/payroll/reports/annual', { ...tenant, query: { year } }),

    // Inventory
    getInventorySettings: () => request('GET', '/inventory/settings', tenant),
    updateInventorySettings: (input) => request('PUT', '/inventory/settings', { ...tenant, body: input }),
    listWarehouses: (includeInactive) =>
      request('GET', '/inventory/warehouses', { ...tenant, query: { includeInactive: includeInactive ? 'true' : undefined } }),
    createWarehouse: (input) => request('POST', '/inventory/warehouses', { ...tenant, body: input }),
    updateWarehouse: (id, input) => request('PUT', `/inventory/warehouses/${enc(id)}`, { ...tenant, body: input }),
    listItems: (q) => request('GET', '/inventory/items', { ...tenant, query: q }),
    createItem: (input) => request('POST', '/inventory/items', { ...tenant, body: input }),
    getItem: (id) => request('GET', `/inventory/items/${enc(id)}`, tenant),
    updateItem: (id, input) => request('PUT', `/inventory/items/${enc(id)}`, { ...tenant, body: input }),
    listInventoryDocuments: (q) => request('GET', '/inventory/documents', { ...tenant, query: q }),
    createInventoryDocument: (input) => request('POST', '/inventory/documents', { ...tenant, body: input }),
    getInventoryDocument: (id) => request('GET', `/inventory/documents/${enc(id)}`, tenant),
    updateInventoryDocument: (id, input) => request('PUT', `/inventory/documents/${enc(id)}`, { ...tenant, body: input }),
    deleteInventoryDocument: (id) => request('DELETE', `/inventory/documents/${enc(id)}`, tenant),
    postInventoryDocument: (id) => request('POST', `/inventory/documents/${enc(id)}/post`, tenant),
    cancelInventoryDocument: (id, input) => request('POST', `/inventory/documents/${enc(id)}/cancel`, { ...tenant, body: input }),
    getInventoryOpening: () => request('GET', '/inventory/opening-balances', tenant),
    createInventoryOpening: (input) => request('POST', '/inventory/opening-balances', { ...tenant, body: input }),
    getStockBalance: (q) => request('GET', '/inventory/reports/balance', { ...tenant, query: q }),
    getStockSummary: (q) => request('GET', '/inventory/reports/summary', { ...tenant, query: q }),
    getItemCard: (q) => request('GET', '/inventory/reports/item-card', { ...tenant, query: q }),

    // Members & invitations
    listMembers: () => request('GET', '/members', tenant),
    createInvitation: (input) => request('POST', '/members/invitations', { ...tenant, body: input }),
    revokeInvitation: (id) => request('DELETE', `/members/invitations/${enc(id)}`, tenant),
    updateMemberRole: (userId, role) => request('PATCH', `/members/${enc(userId)}`, { ...tenant, body: { role } }),
    removeMember: (userId) => request('DELETE', `/members/${enc(userId)}`, tenant),
    getInvitationPreview: (token) => request('GET', `/invitations/${enc(token)}`),
    acceptInvitation: (token) => request('POST', `/invitations/${enc(token)}/accept`),

    // Audit log
    listAuditLog: (q) => request('GET', '/audit-log', { ...tenant, query: q }),
  };
}
