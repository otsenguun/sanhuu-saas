import type {
  Account,
  AccountMappingReport,
  AccountMappingRow,
  BillingInvoice,
  BillingInvoiceDetail,
  BillingPlan,
  CheckoutInput,
  FinancialPositionQuery,
  FinancialPositionReport,
  IncomeStatementQuery,
  IncomeStatementReport,
  OpeningBalances,
  OpeningBalancesInput,
  SubscriptionInfo,
  UpdateAccountMappingInput,
  AuthResponse,
  CancelCashDocumentInput,
  CashBankAccount,
  CashBook,
  CashDocStatus,
  CashDocType,
  CashDocument,
  CashDocumentInput,
  CompanySummary,
  CreateAccountInput,
  CreateCashBankAccountInput,
  CreateCompanyInput,
  CreateFiscalYearInput,
  CreatePartnerInput,
  CreateTransactionTemplateInput,
  FiscalPeriod,
  GeneralLedger,
  JournalEntry,
  JournalEntryInput,
  JournalEntrySummary,
  LoginInput,
  MeResponse,
  Paginated,
  Partner,
  PartnerBalanceReport,
  PartnerType,
  RegisterInput,
  RegistryLookupResult,
  ReverseInput,
  ReverseTransferInput,
  TransactionTemplate,
  TransferInput,
  TrialBalance,
  UpdateAccountInput,
  UpdateCashBankAccountInput,
  UpdatePartnerInput,
  UpdateTransactionTemplateInput,
  EntryStatus,
} from '@sanhuu/shared';

export type JournalEntryListQuery = {
  from?: string;
  to?: string;
  status?: EntryStatus;
  page?: number;
  pageSize?: number;
};

export type DateRange = { from: string; to: string };
export type GeneralLedgerParams = DateRange & { accountId: string };
export type PartnerBalanceParams = DateRange & { accountId?: string; partnerId?: string };

export type PartnerListQuery = {
  search?: string;
  type?: PartnerType;
  role?: 'customer' | 'supplier';
  isActive?: 'true' | 'false';
  page?: number;
  pageSize?: number;
};

export type CashDocumentListQuery = {
  cashBankAccountId?: string;
  type?: CashDocType;
  status?: CashDocStatus;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
};

/**
 * API-ийн endpoint бүрт нэг method. Хоёр хэрэгжүүлэлттэй: http (жинхэнэ backend), mock (санах ойд).
 * Tenant (ledger, partners, treasury) method-ууд сонгосон компанийг `companyStore`-оос авна (X-Company-Id).
 * Алдаа гарвал `ApiRequestError` шиднэ.
 */
export interface ApiClient {
  // Auth
  register(input: RegisterInput): Promise<AuthResponse>;
  login(input: LoginInput): Promise<AuthResponse>;
  /** Refresh cookie-гоор шинэ access token авна */
  refresh(): Promise<AuthResponse>;
  logout(): Promise<void>;
  me(): Promise<MeResponse>;

  // Companies
  listCompanies(): Promise<CompanySummary[]>;
  createCompany(input: CreateCompanyInput): Promise<CompanySummary>;
  getCompany(id: string): Promise<CompanySummary>;

  // Ledger: accounts
  listAccounts(): Promise<Account[]>;
  createAccount(input: CreateAccountInput): Promise<Account>;
  updateAccount(id: string, input: UpdateAccountInput): Promise<Account>;

  // Ledger: periods
  listPeriods(year: number): Promise<FiscalPeriod[]>;
  closePeriod(id: string): Promise<FiscalPeriod>;
  reopenPeriod(id: string): Promise<FiscalPeriod>;
  /** POST /ledger/periods/years — 12 үе үүсгэнэ, аль нэг нь байвал 409 */
  createFiscalYear(input: CreateFiscalYearInput): Promise<FiscalPeriod[]>;

  // Ledger: journal entries
  listJournalEntries(query: JournalEntryListQuery): Promise<Paginated<JournalEntrySummary>>;
  createJournalEntry(input: JournalEntryInput): Promise<JournalEntry>;
  getJournalEntry(id: string): Promise<JournalEntry>;
  updateJournalEntry(id: string, input: JournalEntryInput): Promise<JournalEntry>;
  deleteJournalEntry(id: string): Promise<void>;
  postJournalEntry(id: string): Promise<JournalEntry>;
  reverseJournalEntry(id: string, input: ReverseInput): Promise<JournalEntry>;

  // Ledger: reports
  getTrialBalance(range: DateRange): Promise<TrialBalance>;
  getGeneralLedger(params: GeneralLedgerParams): Promise<GeneralLedger>;
  getPartnerBalances(params: PartnerBalanceParams): Promise<PartnerBalanceReport>;

  // Partners
  listPartners(query: PartnerListQuery): Promise<Paginated<Partner>>;
  createPartner(input: CreatePartnerInput): Promise<Partner>;
  getPartner(id: string): Promise<Partner>;
  updatePartner(id: string, input: UpdatePartnerInput): Promise<Partner>;
  /** Татварын нээлттэй мэдээллээс регистрээр хайна. Олдохгүй бол found=false (алдаа биш) */
  lookupRegistry(regNo: string): Promise<RegistryLookupResult>;

  // Treasury: касс, харилцах
  listCashBankAccounts(): Promise<CashBankAccount[]>;
  createCashBankAccount(input: CreateCashBankAccountInput): Promise<CashBankAccount>;
  updateCashBankAccount(id: string, input: UpdateCashBankAccountInput): Promise<CashBankAccount>;
  getCashBook(cashBankAccountId: string, range: DateRange): Promise<CashBook>;

  // Treasury: гүйлгээний загвар
  listTransactionTemplates(): Promise<TransactionTemplate[]>;
  createTransactionTemplate(input: CreateTransactionTemplateInput): Promise<TransactionTemplate>;
  updateTransactionTemplate(id: string, input: UpdateTransactionTemplateInput): Promise<TransactionTemplate>;

  // Treasury: мөнгөн баримт
  listCashDocuments(query: CashDocumentListQuery): Promise<Paginated<CashDocument>>;
  createCashDocument(input: CashDocumentInput): Promise<CashDocument>;
  getCashDocument(id: string): Promise<CashDocument>;
  updateCashDocument(id: string, input: CashDocumentInput): Promise<CashDocument>;
  deleteCashDocument(id: string): Promise<void>;
  postCashDocument(id: string): Promise<CashDocument>;
  cancelCashDocument(id: string, input: CancelCashDocumentInput): Promise<CashDocument>;

  // Treasury: дотоод шилжүүлэг
  createTransfer(input: TransferInput): Promise<JournalEntry>;
  /** Шилжүүлгийг сторно хийнэ (зөвхөн мөнгөн баримтад холбогдоогүй treasury бичилт) */
  reverseTransfer(entryId: string, input: ReverseTransferInput): Promise<JournalEntry>;

  // Billing (захиалга, QPay)
  /** Bearer л шаардлагатай (tenant биш) */
  listBillingPlans(): Promise<BillingPlan[]>;
  getSubscription(): Promise<SubscriptionInfo>;
  /** owner. Ижил хүчинтэй pending нэхэмжлэх байвал түүнийг буцаана */
  checkout(input: CheckoutInput): Promise<BillingInvoiceDetail>;
  /** owner, chief_accountant */
  listBillingInvoices(): Promise<BillingInvoice[]>;
  /** owner, chief_accountant. pending бол QPay-ээр дахин шалгана (polling) */
  getBillingInvoiceStatus(id: string): Promise<BillingInvoiceDetail>;

  // Statements (СБТ, ОДТ, мөрийн холбоос, эхний үлдэгдэл)
  getFinancialPosition(query: FinancialPositionQuery): Promise<FinancialPositionReport>;
  getIncomeStatement(query: IncomeStatementQuery): Promise<IncomeStatementReport>;
  getAccountMapping(): Promise<AccountMappingReport>;
  /** owner, chief_accountant */
  updateAccountMapping(accountId: string, input: UpdateAccountMappingInput): Promise<AccountMappingRow>;
  getOpeningBalances(): Promise<OpeningBalances>;
  /** owner, chief_accountant. Хуучныг сторнодож шинийг батлана; lines=[] бол цуцална */
  saveOpeningBalances(input: OpeningBalancesInput): Promise<OpeningBalances>;
}
