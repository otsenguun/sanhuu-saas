import type {
  RecurringEntry,
  RecurringEntryDetail,
  RecurringEntryInput,
  RecurringDueItem,
  RecurringGenerateInput,
  RecurringGenerateResult,
  DataImportKind,
  DataImportResult,
  AdminChangePlanInput,
  AdminCompanyDetail,
  AdminCompanyQuery,
  AdminCompanyRow,
  AdminExtendInput,
  AdminManualPaymentInput,
  AdminOverview,
  AdminUserQuery,
  AdminUserRow,
  BankRule,
  BankRuleInput,
  BankStatementImport,
  BankStatementImportInput,
  BankStatementImportProfile,
  BankStatementImportResult,
  BankStatementLine,
  BankStatementLineQuery,
  BulkPostResult,
  PostBankStatementLineInput,
} from '@sanhuu/shared';
export type BankLineListQuery = Omit<BankStatementLineQuery, 'page' | 'pageSize'> & { page?: number; pageSize?: number };
import type {
  ArapSummary,
  DashboardData,
  CompaniesOverview,
  CashFlowReport,
  EquityChangesReport,
  PeriodCloseChecklist,
  YearEndCloseInput,
  YearEndClosePreview,
  CurrencyCode,
  EffectiveRate,
  ExchangeRate,
  ExchangeRateQuery,
  FxRevaluationPreview,
  PostFxRevaluationInput,
  UpsertExchangeRatesInput,
  AutoSettleInput,
  AutoSettleResult,
  CreateSettlementInput,
  OpenItem,
  OpenItemDetail,
  OpenItemPage,
  OpenItemQuery,
  PartnerLedger,
  Settlement,
  EbarimtSendDataResult,
  EbarimtSettings,
  EbarimtSettingsInput,
  EbarimtStatus,
  IssueReceiptInput,
  Receipt,
  ReceiptQuery,
  Account,
  AgingQuery,
  AgingReport,
  AllocationInput,
  CancelInvoiceInput,
  Invoice,
  InvoiceKind,
  InvoiceQuery,
  InvoiceSummary,
  InvoicingSettings,
  InvoicingSettingsInput,
  PaymentAllocation,
  PurchaseInvoiceInput,
  SalesInvoiceInput,
  StatementOfAccount,
  StatementQuery,
  TaxRate,
  UnallocatedPayment,
  UnallocatedPaymentsQuery,
  VatRegister,
  VatRegisterQuery,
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
  AuditEntry,
  AuditLogQuery,
  CreateInvitationInput,
  CreatedInvitation,
  InvitationPreview,
  LoginResponse,
  MembersOverview,
  MemberDto,
  MfaCodeInput,
  ForgotPasswordInput,
  ResetPasswordInput,
  ChangePasswordInput,
  MfaDisableInput,
  MfaLoginInput,
  MfaRecoveryCodes,
  MfaSetup,
  MfaStatus,
  CompanyRole,
} from '@sanhuu/shared';

import type {
  CancelInventoryDocumentInput,
  InventoryDocument,
  InventoryOpeningInput,
  InventoryOpeningOverview,
  InventoryDocumentInput,
  InventoryDocumentListQuery,
  InventoryDocumentSummary,
  InventorySettings,
  InventorySettingsInput,
  Item,
  ItemCardQuery,
  ItemCardReport,
  ItemInput,
  ItemListQuery,
  StockBalanceQuery,
  StockBalanceReport,
  StockSummaryQuery,
  StockSummaryReport,
  Warehouse,
  WarehouseInput,
} from '@sanhuu/shared';

import type {
  ActivateAssetInput,
  Asset,
  AssetCategory,
  AssetCategoryInput,
  AssetInput,
  AssetListQuery,
  AssetRegisterQuery,
  AssetRegisterReport,
  AssetSchedule,
  AssetSummary,
  CancelDisposalInput,
  DepreciationReport,
  DepreciationReportQuery,
  DepreciationRun,
  DepreciationRunDetail,
  DepreciationRunInput,
  DepreciationRunPreview,
  DisposeAssetInput,
  FixedAssetSettings,
  FixedAssetSettingsInput,
  AnnualPayrollReport,
  AverageWage,
  CreatePayrollRunInput,
  Employee,
  EmployeeInput,
  EmployeeListQuery,
  PayrollLineInput,
  PayrollAdvance,
  PayrollAdvanceInput,
  PayrollAdvanceSummary,
  PayrollAdvancesQuery,
  CancelPayrollAdvanceInput,
  PayrollParameters,
  PayrollRun,
  PayrollRunSummary,
  PayrollSettings,
  PayrollSettingsInput,
  Payslip,
  InsuredType,
  OrgUnit,
  OrgUnitInput,
  OrgUnitKind,
} from '@sanhuu/shared';

export type PayrollEmployeeListQuery = Partial<Omit<EmployeeListQuery, 'page' | 'pageSize'>> & { page?: number; pageSize?: number };

export type FixedAssetListQuery = Partial<Omit<AssetListQuery, 'page' | 'pageSize'>> & { page?: number; pageSize?: number };

export type InventoryItemListQuery = Partial<Omit<ItemListQuery, 'page' | 'pageSize'>> & { page?: number; pageSize?: number };
export type InventoryDocListQuery = Partial<Omit<InventoryDocumentListQuery, 'page' | 'pageSize'>> & { page?: number; pageSize?: number };

export type AuditListQuery = Partial<Omit<AuditLogQuery, 'page' | 'pageSize'>> & { page?: number; pageSize?: number };

export type JournalEntryListQuery = {
  from?: string;
  to?: string;
  status?: EntryStatus;
  page?: number;
  pageSize?: number;
};

export type InvoiceListQuery = Partial<Omit<InvoiceQuery, 'page' | 'pageSize'>> & { page?: number; pageSize?: number };
export type InvoiceInput = SalesInvoiceInput | PurchaseInvoiceInput;
export type AllocationListQuery = { invoiceId?: string; cashDocumentId?: string };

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

export type ReceiptListQuery = Partial<Omit<ReceiptQuery, 'page' | 'pageSize'>> & { page?: number; pageSize?: number };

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
  /** 2FA идэвхтэй бол MfaChallenge (isMfaChallenge) */
  login(input: LoginInput): Promise<LoginResponse>;
  loginMfa(input: MfaLoginInput): Promise<AuthResponse>;
  getMfaStatus(): Promise<MfaStatus>;
  setupMfa(): Promise<MfaSetup>;
  enableMfa(input: MfaCodeInput): Promise<MfaRecoveryCodes>;
  disableMfa(input: MfaDisableInput): Promise<void>;
  regenerateRecoveryCodes(input: MfaCodeInput): Promise<MfaRecoveryCodes>;
  forgotPassword(input: ForgotPasswordInput): Promise<void>;
  resetPassword(input: ResetPasswordInput): Promise<void>;
  changePassword(input: ChangePasswordInput): Promise<void>;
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

  // Iteration 11: ханш, ханшийн тэгшитгэл
  listExchangeRates(q?: ExchangeRateQuery): Promise<ExchangeRate[]>;
  upsertExchangeRates(input: UpsertExchangeRatesInput): Promise<ExchangeRate[]>;
  deleteExchangeRate(id: string): Promise<void>;
  getEffectiveRate(currency: CurrencyCode, date: string): Promise<EffectiveRate>;
  getFxRevaluation(periodId: string): Promise<FxRevaluationPreview>;
  postFxRevaluation(input: PostFxRevaluationInput): Promise<JournalEntry>;
  cancelFxRevaluation(entryId: string): Promise<JournalEntry>;

  // Iteration 11b: хаалт
  getPeriodCloseChecklist(periodId: string): Promise<PeriodCloseChecklist>;
  getYearEndClose(fiscalYear: number): Promise<YearEndClosePreview>;
  yearEndClose(input: YearEndCloseInput): Promise<YearEndClosePreview>;
  cancelYearEndClose(fiscalYear: number): Promise<YearEndClosePreview>;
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

  // Давтагдах журналын бичилт
  listRecurringEntries(includeInactive?: boolean): Promise<RecurringEntry[]>;
  createRecurringEntry(input: RecurringEntryInput): Promise<RecurringEntry>;
  getRecurringEntry(id: string): Promise<RecurringEntryDetail>;
  updateRecurringEntry(id: string, input: RecurringEntryInput): Promise<RecurringEntry>;
  deleteRecurringEntry(id: string): Promise<void>;
  listRecurringDue(asOf?: string): Promise<RecurringDueItem[]>;
  generateRecurringEntries(input: RecurringGenerateInput): Promise<RecurringGenerateResult>;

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

  // Платформын админ (X-Company-Id шаардлагагүй; platform admin + 2FA)
  adminOverview(): Promise<AdminOverview>;
  adminListCompanies(query: Partial<AdminCompanyQuery>): Promise<Paginated<AdminCompanyRow>>;
  adminGetCompany(id: string): Promise<AdminCompanyDetail>;
  adminExtend(id: string, input: AdminExtendInput): Promise<AdminCompanyDetail>;
  adminChangePlan(id: string, input: AdminChangePlanInput): Promise<AdminCompanyDetail>;
  adminManualPayment(id: string, input: AdminManualPaymentInput): Promise<AdminCompanyDetail>;
  adminListUsers(query: Partial<AdminUserQuery>): Promise<Paginated<AdminUserRow>>;
  adminDeactivateUser(id: string): Promise<AdminUserRow>;
  adminActivateUser(id: string): Promise<AdminUserRow>;
  adminResetMfa(id: string): Promise<AdminUserRow>;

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
  /** Iteration 12: МГТ (шууд арга) */
  getCashFlow(query: IncomeStatementQuery): Promise<CashFlowReport>;
  getEquityChanges(query: IncomeStatementQuery): Promise<EquityChangesReport>;
  getAccountMapping(): Promise<AccountMappingReport>;
  /** owner, chief_accountant */
  updateAccountMapping(accountId: string, input: UpdateAccountMappingInput): Promise<AccountMappingRow>;
  getOpeningBalances(): Promise<OpeningBalances>;
  /** owner, chief_accountant. Хуучныг сторнодож шинийг батлана; lines=[] бол цуцална */
  saveOpeningBalances(input: OpeningBalancesInput): Promise<OpeningBalances>;

  // Invoicing: тохиргоо
  getInvoicingSettings(): Promise<InvoicingSettings>;
  /** owner, chief_accountant */
  updateInvoicingSettings(input: InvoicingSettingsInput): Promise<InvoicingSettings>;
  listTaxRates(code?: string): Promise<TaxRate[]>;

  // Invoicing: борлуулалт (sales) / худалдан авалтын (purchase) нэхэмжлэх
  listInvoices(kind: InvoiceKind, query: InvoiceListQuery): Promise<Paginated<InvoiceSummary>>;
  createInvoice(kind: InvoiceKind, input: InvoiceInput): Promise<Invoice>;
  getInvoice(kind: InvoiceKind, id: string): Promise<Invoice>;
  /** Зөвхөн ноорог */
  updateInvoice(kind: InvoiceKind, id: string, input: InvoiceInput): Promise<Invoice>;
  deleteInvoice(kind: InvoiceKind, id: string): Promise<void>;
  /** Дугаар олгож, source='invoicing' журналын бичилт үүсгэнэ */
  postInvoice(kind: InvoiceKind, id: string): Promise<Invoice>;
  /** Сторно; хүчинтэй тулгалттай бол 409 */
  cancelInvoice(kind: InvoiceKind, id: string, input: CancelInvoiceInput): Promise<Invoice>;

  // Invoicing: төлбөрийн тулгалт
  listAllocations(query: AllocationListQuery): Promise<PaymentAllocation[]>;
  createAllocation(input: AllocationInput): Promise<PaymentAllocation>;
  deleteAllocation(id: string): Promise<void>;
  listUnallocatedPayments(query: UnallocatedPaymentsQuery): Promise<UnallocatedPayment[]>;

  // Excel-ээс өгөгдөл импорт. dryRun=false үед алдаатай бол 400 (ApiRequestError.body = DataImportResult)
  importData(kind: DataImportKind, body: { rows: unknown[]; date?: string }, dryRun: boolean): Promise<DataImportResult>;

  // Банкны хуулга (Iteration 14)
  getImportProfile(cashBankAccountId: string): Promise<BankStatementImportProfile | null>;
  saveImportProfile(cashBankAccountId: string, profile: BankStatementImportProfile): Promise<BankStatementImportProfile>;
  importBankStatement(input: BankStatementImportInput): Promise<BankStatementImportResult>;
  listBankStatementImports(cashBankAccountId: string): Promise<BankStatementImport[]>;
  listBankStatementLines(query: BankLineListQuery): Promise<Paginated<BankStatementLine>>;
  postBankStatementLine(id: string, input: PostBankStatementLineInput): Promise<BankStatementLine>;
  ignoreBankStatementLine(id: string): Promise<BankStatementLine>;
  restoreBankStatementLine(id: string): Promise<BankStatementLine>;
  postSuggestedBankLines(ids: string[]): Promise<BulkPostResult>;
  listBankRules(): Promise<BankRule[]>;
  createBankRule(input: BankRuleInput): Promise<BankRule>;
  updateBankRule(id: string, input: BankRuleInput): Promise<BankRule>;
  deleteBankRule(id: string): Promise<void>;

  // Авлага / өглөг (arap)
  getArapSummary(date?: string): Promise<ArapSummary>;
  getDashboard(date?: string): Promise<DashboardData>;
  /** Нягтлан оффисын самбар: Bearer л шаардана (X-Company-Id үгүй) */
  getCompaniesOverview(date?: string): Promise<CompaniesOverview>;
  listOpenItems(query: Partial<OpenItemQuery> & { side: PartnerLedger }): Promise<OpenItemPage>;
  getOpenItem(lineId: string): Promise<OpenItemDetail>;
  listSettlementCandidates(lineId: string): Promise<OpenItem[]>;
  /** owner, chief_accountant, accountant */
  createSettlement(input: CreateSettlementInput): Promise<Settlement>;
  autoSettle(input: AutoSettleInput): Promise<AutoSettleResult>;
  deleteSettlement(id: string): Promise<void>;

  // Invoicing: тайлан
  getAgingReport(query: AgingQuery): Promise<AgingReport>;
  getStatementOfAccount(query: StatementQuery): Promise<StatementOfAccount>;
  getVatRegister(query: VatRegisterQuery): Promise<VatRegister>;

  // e-barimt (ТЕГ PosAPI)
  getEbarimtSettings(): Promise<EbarimtSettings>;
  /** owner, chief_accountant */
  updateEbarimtSettings(input: EbarimtSettingsInput): Promise<EbarimtSettings>;
  listReceipts(query: ReceiptListQuery): Promise<Paginated<Receipt>>;
  getReceipt(id: string): Promise<Receipt>;
  /** Батлагдсан борлуулалтын нэхэмжлэхэд. PosAPI алдаа өгвөл ч 201 + status='failed' */
  issueReceipt(input: IssueReceiptInput): Promise<Receipt>;
  /** Зөвхөн issued */
  returnReceipt(id: string): Promise<Receipt>;
  /** Зөвхөн failed */
  retryReceipt(id: string): Promise<Receipt>;
  /** PosAPI хүрэхгүй бол 502 */
  getEbarimtStatus(): Promise<EbarimtStatus>;
  sendEbarimtData(): Promise<EbarimtSendDataResult>;

  // Inventory (Бараа материал)
  getInventorySettings(): Promise<InventorySettings>;
  /** owner, chief_accountant. Хөдөлгөөнтэй бол costingMethod өөрчлөхөд 409 */
  updateInventorySettings(input: InventorySettingsInput): Promise<InventorySettings>;
  listWarehouses(includeInactive?: boolean): Promise<Warehouse[]>;
  createWarehouse(input: WarehouseInput): Promise<Warehouse>;
  updateWarehouse(id: string, input: WarehouseInput): Promise<Warehouse>;
  listItems(query: InventoryItemListQuery): Promise<Paginated<Item>>;
  createItem(input: ItemInput): Promise<Item>;
  getItem(id: string): Promise<Item>;
  updateItem(id: string, input: ItemInput): Promise<Item>;
  listInventoryDocuments(query: InventoryDocListQuery): Promise<Paginated<InventoryDocumentSummary>>;
  createInventoryDocument(input: InventoryDocumentInput): Promise<InventoryDocument>;
  getInventoryDocument(id: string): Promise<InventoryDocument>;
  updateInventoryDocument(id: string, input: InventoryDocumentInput): Promise<InventoryDocument>;
  deleteInventoryDocument(id: string): Promise<void>;
  postInventoryDocument(id: string): Promise<InventoryDocument>;
  cancelInventoryDocument(id: string, input: CancelInventoryDocumentInput): Promise<InventoryDocument>;
  getInventoryOpening(): Promise<InventoryOpeningOverview>;
  createInventoryOpening(input: InventoryOpeningInput): Promise<InventoryDocument>;
  getStockBalance(query: StockBalanceQuery): Promise<StockBalanceReport>;
  getStockSummary(query: StockSummaryQuery): Promise<StockSummaryReport>;
  getItemCard(query: ItemCardQuery): Promise<ItemCardReport>;

  // Fixed assets (Үндсэн хөрөнгө)
  getFixedAssetSettings(): Promise<FixedAssetSettings>;
  /** owner, chief_accountant */
  updateFixedAssetSettings(input: FixedAssetSettingsInput): Promise<FixedAssetSettings>;
  listAssetCategories(includeInactive?: boolean): Promise<AssetCategory[]>;
  /** owner, chief_accountant; код давхардвал 409 */
  createAssetCategory(input: AssetCategoryInput): Promise<AssetCategory>;
  updateAssetCategory(id: string, input: AssetCategoryInput): Promise<AssetCategory>;
  listAssets(query: FixedAssetListQuery): Promise<Paginated<AssetSummary>>;
  createAsset(input: AssetInput): Promise<Asset>;
  getAsset(id: string): Promise<Asset>;
  updateAsset(id: string, input: AssetInput): Promise<Asset>;
  deleteAsset(id: string): Promise<void>;
  activateAsset(id: string, input: ActivateAssetInput): Promise<Asset>;
  disposeAsset(id: string, input: DisposeAssetInput): Promise<Asset>;
  cancelAssetDisposal(id: string, input: CancelDisposalInput): Promise<Asset>;
  getAssetSchedule(id: string): Promise<AssetSchedule>;
  listDepreciationRuns(): Promise<DepreciationRun[]>;
  previewDepreciationRun(input: DepreciationRunInput): Promise<DepreciationRunPreview>;
  createDepreciationRun(input: DepreciationRunInput): Promise<DepreciationRun>;
  getDepreciationRun(id: string): Promise<DepreciationRunDetail>;
  cancelDepreciationRun(id: string): Promise<DepreciationRun>;
  getAssetRegister(query: AssetRegisterQuery): Promise<AssetRegisterReport>;
  getAssetDepreciationReport(query: DepreciationReportQuery): Promise<DepreciationReport>;

  // Payroll (Цалин)
  getPayrollParameters(date?: string): Promise<PayrollParameters>;
  getPayrollSettings(): Promise<PayrollSettings>;
  /** owner, chief_accountant */
  updatePayrollSettings(input: PayrollSettingsInput): Promise<PayrollSettings>;
  listEmployees(query: PayrollEmployeeListQuery): Promise<Paginated<Employee>>;
  /** код эсвэл РД давхардвал 409 */
  createEmployee(input: EmployeeInput): Promise<Employee>;
  getEmployee(id: string): Promise<Employee>;
  updateEmployee(id: string, input: EmployeeInput): Promise<Employee>;
  listPayrollRuns(): Promise<PayrollRunSummary[]>;
  /** тухайн сард draft/posted байвал 409 */
  createPayrollRun(input: CreatePayrollRunInput): Promise<PayrollRun>;
  getPayrollRun(id: string): Promise<PayrollRun>;
  listPayrollAdvances(q?: PayrollAdvancesQuery): Promise<PayrollAdvanceSummary[]>;
  createPayrollAdvance(input: PayrollAdvanceInput): Promise<PayrollAdvance>;
  getPayrollAdvance(id: string): Promise<PayrollAdvance>;
  cancelPayrollAdvance(id: string, input?: CancelPayrollAdvanceInput): Promise<PayrollAdvance>;
  updatePayrollLine(runId: string, lineId: string, input: PayrollLineInput): Promise<PayrollRun>;
  refreshPayrollRun(id: string): Promise<PayrollRun>;
  deletePayrollRun(id: string): Promise<void>;
  postPayrollRun(id: string): Promise<PayrollRun>;
  cancelPayrollRun(id: string): Promise<PayrollRun>;
  getPayslip(runId: string, employeeId: string): Promise<Payslip>;
  getAverageWage(employeeId: string, year: number, month: number): Promise<AverageWage>;
  getAnnualPayrollReport(year: number): Promise<AnnualPayrollReport>;
  listInsuredTypes(date?: string): Promise<InsuredType[]>;
  listOrgUnits(query?: { kind?: OrgUnitKind; includeInactive?: boolean }): Promise<OrgUnit[]>;
  /** owner, chief_accountant, accountant */
  createOrgUnit(input: OrgUnitInput): Promise<OrgUnit>;
  updateOrgUnit(id: string, input: OrgUnitInput): Promise<OrgUnit>;

  // Members & invitations
  listMembers(): Promise<MembersOverview>;
  createInvitation(input: CreateInvitationInput): Promise<CreatedInvitation>;
  revokeInvitation(id: string): Promise<void>;
  updateMemberRole(userId: string, role: CompanyRole): Promise<MemberDto>;
  removeMember(userId: string): Promise<void>;
  getInvitationPreview(token: string): Promise<InvitationPreview>;
  acceptInvitation(token: string): Promise<CompanySummary>;

  // Audit log
  listAuditLog(query: AuditListQuery): Promise<Paginated<AuditEntry>>;
}
