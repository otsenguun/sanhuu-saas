import type {
  Account,
  AuthResponse,
  CompanySummary,
  CreateAccountInput,
  CreateCompanyInput,
  FiscalPeriod,
  GeneralLedger,
  JournalEntry,
  JournalEntryInput,
  JournalEntrySummary,
  LoginInput,
  MeResponse,
  Paginated,
  RegisterInput,
  ReverseInput,
  TrialBalance,
  UpdateAccountInput,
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

/**
 * API-ийн endpoint бүрт нэг method. Хоёр хэрэгжүүлэлттэй: http (жинхэнэ backend), mock (санах ойд).
 * Tenant (ledger) method-ууд сонгосон компанийг `companyStore`-оос авна (X-Company-Id).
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
}
