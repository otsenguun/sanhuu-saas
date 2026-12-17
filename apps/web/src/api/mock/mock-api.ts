import Decimal from 'decimal.js';
import {
  BankRuleInput,
  BankStatementImportInput,
  BankStatementImportProfile,
  BankStatementLineQuery,
  PostBankStatementLineInput,
  type BankRule,
  type BankStatementImport,
  type BankStatementImportResult,
  type BankStatementLine,
  type BankStatementLineInput,
  type BankStatementLineStatus,
  type BulkPostResult,
} from '@sanhuu/shared';
import { buildDashboard } from './dashboard-logic';
import * as adminLogic from './admin-logic';
import { lineHash, suggestForLine, type SugContext } from './bank-statements-logic';
import {
  AuditAction,
  CreateInvitationInput,
  MfaCodeInput,
  ForgotPasswordInput,
  ResetPasswordInput,
  ChangePasswordInput,
  PASSWORD_RESET_TTL_MINUTES,
  MfaDisableInput,
  MfaLoginInput,
  UpdateMemberInput,
  type AuditEntry,
  type InvitationDto,
  type MemberDto,
  type MembersOverview,
  AccountTypeLabel,
  AgingQuery,
  AllocationInput,
  CancelCashDocumentInput,
  CancelInvoiceInput,
  CashDocumentInput,
  CheckoutInput,
  EbarimtSettingsInput,
  IssueReceiptInput,
  InvoiceKindLabel,
  InvoicingSettingsInput,
  PurchaseInvoiceInput,
  SalesInvoiceInput,
  StatementQuery,
  VatRegisterQuery,
  sumMoney,
  CreateAccountInput,
  CreateCashBankAccountInput,
  CreateCompanyInput,
  CreateFiscalYearInput,
  CreatePartnerInput,
  type DataImportKind,
  type DataImportResult,
  CreateTransactionTemplateInput,
  JournalEntryInput,
  RecurringEntryInput,
  RecurringGenerateInput,
  RECURRING_MAX_DUE_PER_ENTRY,
  type RecurringDueItem,
  type RecurringEntryDetail,
  type RecurringGenerateResult,
  FinancialPositionQuery,
  IncomeStatementQuery,
  LoginInput,
  ORG_REGNO_REGEX,
  OpeningBalancesInput,
  UpdateAccountMappingInput,
  openingBalanceTotals,
  PERSON_REGNO_REGEX,
  RegisterInput,
  ReverseInput,
  ReverseTransferInput,
  TransferInput,
  UpdateAccountInput,
  UpdateCashBankAccountInput,
  UpdatePartnerInput,
  UpdateTransactionTemplateInput,
  formatMoney,
  type Account,
  type AccountMappingReport,
  type AccountMappingRow,
  type AccountStatementLineKind,
  type EbarimtSettings,
  type Receipt,
  type AgingReport,
  type AuthResponse,
  type Invoice,
  type InvoiceKind,
  type InvoiceLineInput,
  type InvoiceStatus,
  type InvoiceSummary,
  type InvoicingSettings,
  type PaymentAllocation,
  type SettingsAccount,
  type StatementLine,
  type StatementOfAccount,
  type TaxRate,
  type UnallocatedPayment,
  type VatRegister,
  type VatTreatment,
  type BillingInvoice,
  type BillingModuleCode,
  type BillingInvoiceDetail,
  type CompanySubscription,
  type OpeningBalances,
  type SubscriptionInfo,
  type CashBankAccount,
  type CashBankKind,
  type CashDocStatus,
  type CashDocType,
  type CashDocument,
  type CompanyRole,
  type CompanySummary,
  type EntrySource,
  type EntryStatus,
  type FiscalPeriod,
  type JournalEntry,
  type JournalEntrySummary,
  type Paginated,
  type Partner,
  type TransactionTemplate,
  type UserDto,
  UpsertExchangeRatesInput,
  PRACTICE_MAX_COMPANIES,
  type CloseCheckItem,
  type ExchangeRate,
} from '@sanhuu/shared';
import type { z } from 'zod';
import {
  CancelInventoryDocumentInput,
  InventoryDocumentInput,
  InventoryOpeningInput,
  type InventoryOpeningOverview,
  InventoryDocumentPrefix,
  InventoryDocumentTypeLabel,
  InventorySettingsInput,
  ItemInput,
  WarehouseInput,
  type CostingMethod,
  type InventoryDocument,
  type InventoryDocumentStatus,
  type InventoryDocumentSummary,
  type InventoryDocumentType,
  type InventorySettings,
  type Item,
  type Warehouse,
} from '@sanhuu/shared';
import {
  AutoSettleInput,
  CreateSettlementInput,
  OpenItemQuery,
  type AutoSettleResult,
  type OpenItem,
  type OpenItemDetail,
  type OpenItemDocument,
  type PartnerLedger,
} from '@sanhuu/shared';
import {
  buildOpenItems,
  buildSummary,
  checkSettlement,
  planAutoSettle,
  queryOpenItems,
  type ArapLine,
  type StoredSettlement as ArapSettlement,
} from './arap-logic';
import {
  assertLatest,
  balanceOf,
  computeBalanceReport,
  computeItemCard,
  computeSummaryReport,
  lineAmount,
  unitCostOf,
  planPosting,
  type StockMovement,
} from './inventory-logic';
import type { ApiClient, FixedAssetListQuery, InventoryDocListQuery } from '../client';
import {
  ActivateAssetInput,
  AssetCategoryInput,
  AssetInput,
  CancelDisposalInput,
  DepreciationRunInput,
  DisposeAssetInput,
  FixedAssetSettingsInput,
  type Asset,
  type AssetCategory,
  type AssetRegisterQuery,
  type AssetRegisterReport,
  type AssetSchedule,
  type AssetStatus,
  type AssetSummary,
  type DepreciationReport,
  type DepreciationReportQuery,
  type DepreciationRun,
  type DepreciationRunLine,
  type DepreciationRunPreview,
  type FixedAssetSettings,
} from '@sanhuu/shared';
import {
  CreatePayrollRunInput,
  EmployeeInput,
  PayrollLineInput,
  PayrollAdvanceInput,
  CancelPayrollAdvanceInput,
  PayrollAdvancesQuery,
  VACATION_AVERAGE_MONTHS,
  PayrollSettingsInput,
  OrgUnitInput,
  type InsuredType,
  type OrgUnit,
  type OrgUnitKind,
  type AnnualPayrollReport,
  type AverageWage,
  type AnnualPayrollRow,
  type Employee,
  type Payslip,
  type PayrollLine,
  type PayrollAdvance,
  type PayrollAdvanceSummary,
  type PayrollRun,
  type PayrollRunSummary,
  type PayrollSettings,
  type PayrollTotals,
} from '@sanhuu/shared';
import { calcLine, defaultWorkedDays, insuredTypesFor, parametersFor, weekdaysInMonth } from './payroll-logic';
import { addMonths, buildSchedule, monthAmounts, periodOf, plannedAccumulated, startPeriodOf, type DepInput } from './fixed-assets-logic';
import { ApiRequestError, ModuleNotInPlanError, PaymentRequiredError } from '../errors';
import { validateImportRows } from './data-import-logic';
import { companyStore, subscriptionEvents, tokenStore } from '../session';
import { safeStorage } from '@/lib/storage';
import { endOfMonth, today, toIsoDate as toIso } from '@/lib/dates';
import { applyPlaceholders, listOccurrences } from '@/lib/recurring';
import { descendantIds } from '@/lib/account-tree';
import {
  computeGeneralLedger,
  computePartnerBalances,
  computeTrialBalance,
  defaultNormalBalance,
  formatEntryNumber,
  type LedgerLine,
} from './ledger-logic';
import {
  accountNetBalance,
  cashDocPrefix,
  computeCashBook,
  formatCashDocNumber,
  type CashBookSourceLine,
} from './treasury-logic';
import {
  checkMfaCode,
  generateInviteToken,
  generateMfaSecret,
  generateRecoveryCodes,
  inviteExpiry,
  seatLimitReached,
} from './iam-logic';
import {
  DAY_MS,
  MOCK_PLANS,
  advanceSubscription,
  writeModuleOf,
  extendSubscription,
  fakeDeeplinks,
  fakeQrImageBase64,
  findPlan,
  formatBillingInvoiceNumber,
  newTrialSubscription,
  planPrice,
  subscriptionInfo,
} from './billing-logic';
import {
  DEFAULT_EBARIMT_SETTINGS,
  isActiveReceipt,
  resolveBuyer,
  retryBlocker,
  returnBlocker,
  simulatePos,
} from './ebarimt-logic';
import {
  buildAgingReport,
  buildVatRegister,
  computeLines,
  formatInvoiceNumber,
  invoicePrefix,
  paymentStatusOf,
  vatRateOn,
  type AgingSource,
  type VatSourceInvoice,
} from './invoicing-logic';
import {
  ALL_LINES,
  LINE_BY_CODE,
  addDaysIso,
  comparativeRange,
  computeFinancialPosition,
  computeIncomeStatement,
  previousFiscalYearEnd,
  resolveMapping,
  sectionAccepts,
  type ResolvedMapping,
} from './statements-logic';
import {
  CASH_ACCOUNT_SEED,
  CHART_TEMPLATE,
  DEMO_CASH_DOCS,
  DEMO_ENTRIES,
  DEMO_USER,
  PARTNER_SEED,
  REGISTRY_SEED,
  TEMPLATE_SEED,
} from './seed';

/* ------------------------------------------------------------------ */
/* Төрлүүд                                                             */
/* ------------------------------------------------------------------ */

type StoredLine = {
  id: string;
  lineNo: number;
  accountId: string;
  debit: string;
  credit: string;
  description: string | null;
  partnerId: string | null;
};

type StoredEntry = {
  id: string;
  number: string | null;
  date: string;
  description: string;
  reference: string | null;
  status: EntryStatus;
  createdAt: string;
  postedAt: string | null;
  reversalOfId: string | null;
  reversedById: string | null;
  /** Батлагдсан дараалал (ерөнхий дэвтрийн эрэмбэд) */
  postSeq: number | null;
  /** Мөнгөн баримтаас үүссэн (эсвэл түүнийг цуцалсан) бичилт */
  sourceDocumentId: string | null;
  /** manual: журналаас; treasury: мөнгөн баримт, шилжүүлгээс (журналаас засахгүй) */
  source: EntrySource;
  lines: StoredLine[];
};

type StoredCashAccount = {
  id: string;
  kind: CashBankKind;
  name: string;
  accountId: string;
  bankName: string | null;
  bankAccountNumber: string | null;
  isActive: boolean;
};

type StoredTemplate = {
  id: string;
  code: string;
  name: string;
  direction: CashDocType;
  counterAccountId: string;
  requiresPartner: boolean;
  isActive: boolean;
};

type StoredCashDoc = {
  id: string;
  number: string | null;
  type: CashDocType;
  cashBankAccountId: string;
  date: string;
  templateId: string | null;
  counterAccountId: string;
  partnerId: string | null;
  amount: string;
  description: string;
  personName: string | null;
  status: CashDocStatus;
  journalEntryId: string | null;
  createdAt: string;
};

type StoredInvoiceLine = {
  id: string;
  description: string;
  accountId: string;
  quantity: string;
  unitPrice: string;
  vatTreatment: VatTreatment;
  itemId: string | null;
  vatRate: string;
  net: string;
  vat: string;
  total: string;
};

type StoredInvoice = {
  id: string;
  kind: InvoiceKind;
  number: string | null;
  status: InvoiceStatus;
  partnerId: string;
  date: string;
  dueDate: string;
  reference: string | null;
  description: string | null;
  supplierInvoiceNumber: string | null;
  warehouseId: string | null;
  /** Батлахад үүссэн бараа материалын баримт */
  inventoryDocId?: string | null;
  lines: StoredInvoiceLine[];
  journalEntryId: string | null;
  partyAccountId: string | null;
  vatDeductible: boolean;
  reversalEntryId: string | null;
  cancelDate: string | null;
  cancelReason: string | null;
  postedAt: string | null;
  createdAt: string;
};

type StoredAllocation = { id: string; cashDocumentId: string; invoiceId: string; amount: string; createdAt: string };

type StoredInvoicingSettings = {
  arAccountId: string | null;
  apAccountId: string | null;
  outputVatAccountId: string | null;
  inputVatAccountId: string | null;
  defaultRevenueAccountId: string | null;
  defaultExpenseAccountId: string | null;
};

type InvoicingState = {
  invoices: StoredInvoice[];
  allocations: StoredAllocation[];
  settings: StoredInvoicingSettings | null;
  /** "БН-2026" гэх мэт угтвар + оноор дугаарлалт */
  seq: Record<string, number>;
};

type EbarimtState = { settings: EbarimtSettings | null; receipts: Receipt[]; seq: number };

type StoredInventorySettings = {
  costingMethod: CostingMethod;
  inventoryAccountId: string | null;
  cogsAccountId: string | null;
  shortageAccountId: string | null;
  surplusAccountId: string | null;
  defaultWarehouseId: string | null;
};

type StoredItem = Omit<Item, 'inventoryAccount' | 'quantityOnHand' | 'hasMovements'> & { inventoryAccountId: string | null };

type StoredInvDocLine = {
  id: string;
  itemId: string;
  quantity: string;
  unitCost: string | null;
  countedQuantity: string | null;
  description: string | null;
  systemQuantity: string | null;
  /** Батлах үед тооцоолсон нэгж өртөг */
  resultUnitCost: string | null;
  amount: string | null;
};

type StoredInvDoc = {
  id: string;
  type: InventoryDocumentType;
  number: string | null;
  date: string;
  status: InventoryDocumentStatus;
  warehouseId: string;
  toWarehouseId: string | null;
  partnerId: string | null;
  counterAccountId: string | null;
  description: string;
  lines: StoredInvDocLine[];
  journalEntryId: string | null;
  reversalEntryId: string | null;
  postedAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
  /** Нэхэмжлэхээс үүссэн бол нэхэмжлэхийн id (inventory-оос засах/цуцлах хориотой) */
  sourceInvoiceId?: string | null;
  /** Эхний үлдэгдлийн баримт (журналгүй) */
  isOpening?: boolean;
};

/** Бараа материал (хуучин өгөгдөлд байхгүй — stockState() үүсгэнэ) */
type InventoryState = {
  settings: StoredInventorySettings | null;
  warehouses: Warehouse[];
  items: StoredItem[];
  docs: StoredInvDoc[];
  movements: StockMovement[];
  /** Угтвар + оноор дугаарлалт */
  seq: Record<string, number>;
  /** Хөдөлгөөний дараалал */
  mseq: number;
};

type MockCompany = {
  id: string;
  name: string;
  registrationNumber: string;
  isVatPayer: boolean;
  fiscalYearStartMonth: number;
  startYear: number;
  members: { userId: string; role: CompanyRole; joinedAt?: string }[];
  createdAt?: string;
  /** Урилгууд (хуучин өгөгдөлд байхгүй) */
  invitations?: MockInvitation[];
  /** Үйлдлийн түүх, шинэ нь эхэндээ (хуучин өгөгдөлд байхгүй) */
  audit?: AuditEntry[];
  accounts: Account[];
  periods: FiscalPeriod[];
  entries: StoredEntry[];
  /** Он тус бүрийн дугаарлалт */
  numberSeq: Record<string, number>;
  postSeq: number;
  partners: Partner[];
  partnerSeq: number;
  cashAccounts: StoredCashAccount[];
  templates: StoredTemplate[];
  cashDocs: StoredCashDoc[];
  /** "КО-2026" гэх мэт угтвар + оноор дугаарлалт */
  docSeq: Record<string, number>;
  /** Захиалга (billing); null = billing-ээс өмнөх компани (хязгааргүй) */
  subscription: CompanySubscription | null;
  /** Шинэ нь эхэндээ */
  billingInvoices: BillingInvoiceDetail[];
  /** Дансанд шууд тохируулсан тайлангийн мөр: accountId → lineCode */
  statementLines: Record<string, string>;
  /** Борлуулалт, худалдан авалт (хуучин өгөгдөлд байхгүй — invState() үүсгэнэ) */
  invoicing?: InvoicingState;
  /** e-barimt тохиргоо, баримтууд (хуучин өгөгдөлд байхгүй — ebState() үүсгэнэ) */
  ebarimt?: EbarimtState;
  inventory?: InventoryState;
  fixedAssets?: FaState;
  payroll?: PayrollState;
  /** Авлага/өглөгийн тулгалтууд (хуучин өгөгдөлд байхгүй) */
  arap?: { settlements: ArapSettlement[] };
  /** Банкны хуулга (хуучин өгөгдөлд байхгүй) */
  bank?: BankState;
  /** Давтагдах журналын бичилт (хуучин өгөгдөлд байхгүй) */
  recurring?: StoredRecurring[];
};

/* Үндсэн хөрөнгийн хадгалалтын хэлбэр */
type FaCategory = Omit<AssetCategory, 'assetAccount' | 'accumulatedAccount' | 'expenseAccount' | 'activeAssetCount'> & {
  assetAccountId: string;
  accumulatedAccountId: string;
  expenseAccountId: string;
};
type FaAsset = DepInput & {
  id: string;
  code: string;
  name: string;
  categoryId: string;
  acquisitionDate: string;
  status: AssetStatus;
  location: string | null;
  responsiblePerson: string | null;
  description: string | null;
  acquisitionEntryId: string | null;
  activatedAt: string | null;
  disposal: { date: string; type: 'sale' | 'write_off'; proceeds: string; proceedsAccountId: string | null; gainLoss: string; reason: string; entryId: string } | null;
};
type FaRun = DepreciationRun & { lines: DepreciationRunLine[] };
type FaState = { settings: { gainAccountId: string | null; lossAccountId: string | null } | null; categories: FaCategory[]; assets: FaAsset[]; runs: FaRun[] };

type StoredPayrollSettings = {
  salaryExpenseAccountId: string | null;
  employerNdshExpenseAccountId: string | null;
  salaryPayableAccountId: string | null;
  ndshPayableAccountId: string | null;
  pitPayableAccountId: string | null;
  deductionAccountId: string | null;
  advanceAccountId: string | null;
  accidentRate: string;
};
type PrAdvance = {
  id: string;
  date: string;
  year: number;
  month: number;
  status: 'posted' | 'cancelled';
  cashBankAccountId: string;
  description: string | null;
  lines: { id: string; employeeId: string; amount: string }[];
  journalEntryId: string | null;
  reversalEntryId: string | null;
  createdAt: string;
};
type PrRun = Omit<PayrollRun, 'lines' | 'totals' | 'employeeCount'> & { lines: PayrollLine[]; defaultAccidentRate: string };
/** Ажилтны хадгалсан хэлбэр: салбар/хэлтэс/төрлийн нэрийг уншихад тооцно */
type PrEmp = Omit<Employee, 'branch' | 'department' | 'insuredTypeName'> & { branchId: string | null; departmentId: string | null };
type PayrollState = { settings: StoredPayrollSettings | null; employees: PrEmp[]; runs: PrRun[]; orgUnits: OrgUnit[]; advances?: PrAdvance[] };
type PrEmployeeQuery = { search?: string; isActive?: 'true' | 'false'; page?: number; pageSize?: number };

type MockInvitation = InvitationDto & { token: string; status: 'pending' | 'accepted' | 'revoked' };

type MockMfa = { secret: string; enabled: boolean; enabledAt: string | null; recoveryCodes: string[] };

type MockUser = {
  id: string;
  email: string;
  fullName: string;
  password: string;
  mfa?: MockMfa;
  /** Платформын админ самбарын талбарууд (хуучин өгөгдөлд байхгүй) */
  isActive?: boolean;
  isPlatformAdmin?: boolean;
  createdAt?: string;
  lastLoginAt?: string | null;
};
/** Demo хэрэглэгч mock-д админ, 2FA идэвхтэй гэж тооцогдоно (нэвтрэлтэд 2FA код асуухгүй) */
const isDemoUser = (u: MockUser): boolean => u.email === DEMO_USER.email;
const userIsAdmin = (u: MockUser): boolean => u.isPlatformAdmin ?? isDemoUser(u);
const userHasMfa = (u: MockUser): boolean => !!u.mfa?.enabled || (isDemoUser(u) && u.mfa === undefined);

export type MockDb = {
  version: 3;
  users: MockUser[];
  companies: MockCompany[];
  /** Захиалгын нэхэмжлэхийн дугаарлалт (он тус бүр, платформын түвшинд) */
  billingSeq: Record<string, number>;
};

const DB_KEY = 'sanhuu.mock.db.v2';
const LEGACY_DB_KEYS = ['sanhuu.mock.db.v1'];
/** QPay нэхэмжлэхийн хүчинтэй хугацаа (mock) */
const INVOICE_TTL_MS = 15 * 60 * 1000;
/** Mock: нэхэмжлэх үүссэнээс хойш энэ хугацааны дараах төлөв шалгалтад "төлөгдсөн" болно */
const DEFAULT_PAY_DELAY_MS = 6000;
const OPENING_DESCRIPTION = 'Эхний үлдэгдэл';
/** Refresh cookie-г дуурайлгана: нэвтэрсэн хэрэглэгчийн id */
const SESSION_KEY = 'sanhuu.mock.session';

/* ------------------------------------------------------------------ */
/* Туслах функцууд                                                     */
/* ------------------------------------------------------------------ */

const uid = (): string => crypto.randomUUID();
const nowIso = (): string => new Date().toISOString();
const clone = <T>(v: T): T => structuredClone(v);

function fail(status: number, message: string | string[]): never {
  throw new ApiRequestError(status, message);
}

function failValidation(error: z.ZodError): never {
  const messages = [...new Set(error.issues.map((i) => i.message))];
  fail(400, messages);
}

/** Гэрээний zod schema-аар шалгана (backend-ийн ZodPipe-тэй адил 400 буцаана) */
function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const r = schema.safeParse(input);
  if (!r.success) failValidation(r.error);
  return r.data as z.output<S>;
}

function paginate<T>(items: T[], page?: number, pageSize?: number): Paginated<T> {
  const p = Math.max(1, Math.floor(page ?? 1));
  const size = Math.min(200, Math.max(1, Math.floor(pageSize ?? 50)));
  return { items: items.slice((p - 1) * size, p * size), total: items.length, page: p, pageSize: size };
}

function buildAccounts(): Account[] {
  const byCode = new Map<string, Account>();
  for (const t of CHART_TEMPLATE) {
    const parent = t.parent ? byCode.get(t.parent) : undefined;
    byCode.set(t.code, {
      id: uid(),
      code: t.code,
      name: t.name,
      type: t.type,
      normalBalance: t.normalBalance ?? defaultNormalBalance(t.type),
      parentId: parent?.id ?? null,
      isGroup: t.isGroup ?? false,
      isActive: true,
      partnerLedger: t.partnerLedger ?? null,
    });
  }
  return [...byCode.values()];
}

/** Тайлант жилийн 12 үе: эхлэх сараас (жишээ: 7 бол 7..12, дараа оны 1..6) */
function periodsForFiscalYear(year: number, startMonth = 1): FiscalPeriod[] {
  return Array.from({ length: 12 }, (_, i) => {
    const offset = startMonth - 1 + i;
    const y = year + Math.floor(offset / 12);
    const m = (offset % 12) + 1;
    return {
      id: uid(),
      year: y,
      month: m,
      startDate: `${y}-${String(m).padStart(2, '0')}-01`,
      endDate: endOfMonth(y, m),
      status: 'open' as const,
    };
  });
}

function periodFor(c: MockCompany, date: string): FiscalPeriod | undefined {
  return c.periods.find((p) => p.startDate <= date && date <= p.endDate);
}

function assertOpenPeriod(c: MockCompany, date: string): void {
  const p = periodFor(c, date);
  if (!p) fail(400, `${date} огноонд тохирох тайлант үе бүртгэгдээгүй байна. Тайлант үе цэснээс шинэ жил нээнэ үү.`);
  if (p.status === 'closed') fail(400, `${p.year} оны ${p.month}-р сарын тайлант үе хаагдсан тул бичилт хийх боломжгүй`);
}

const partnerNameOf = (c: MockCompany, id: string | null): string | null =>
  id ? (c.partners.find((p) => p.id === id)?.name ?? null) : null;

function summaryOf(e: StoredEntry): JournalEntrySummary {
  return {
    id: e.id,
    number: e.number,
    date: e.date,
    description: e.description,
    reference: e.reference,
    status: e.status,
    totalDebit: e.lines.reduce((a, l) => a.plus(l.debit), new Decimal(0)).toFixed(2),
    totalCredit: e.lines.reduce((a, l) => a.plus(l.credit), new Decimal(0)).toFixed(2),
    createdAt: e.createdAt,
    source: e.source,
  };
}

function hydrate(c: MockCompany, e: StoredEntry): JournalEntry {
  const byId = new Map(c.accounts.map((a) => [a.id, a]));
  return {
    ...summaryOf(e),
    reversalOfId: e.reversalOfId,
    reversedById: e.reversedById,
    postedAt: e.postedAt,
    lines: e.lines.map((l) => ({
      id: l.id,
      lineNo: l.lineNo,
      accountId: l.accountId,
      accountCode: byId.get(l.accountId)?.code ?? '',
      accountName: byId.get(l.accountId)?.name ?? '',
      debit: l.debit,
      credit: l.credit,
      description: l.description,
      partnerId: l.partnerId,
      partnerName: partnerNameOf(c, l.partnerId),
    })),
  };
}

function findEntry(c: MockCompany, id: string): StoredEntry {
  const e = c.entries.find((x) => x.id === id);
  if (!e) fail(404, 'Журналын бичилт олдсонгүй');
  return e;
}

function buildLines(c: MockCompany, input: JournalEntryInput): StoredLine[] {
  const data = parse(JournalEntryInput, input);
  const byId = new Map(c.accounts.map((a) => [a.id, a]));
  const errors: string[] = [];
  data.lines.forEach((l, i) => {
    const a = byId.get(l.accountId);
    if (!a) errors.push(`${i + 1}-р мөр: данс олдсонгүй`);
    else if (a.isGroup) errors.push(`${i + 1}-р мөр: ${a.code} бүлэг данс руу гүйлгээ бичих боломжгүй`);
    else if (!a.isActive) errors.push(`${i + 1}-р мөр: ${a.code} данс идэвхгүй байна`);
    if (l.partnerId && !c.partners.some((p) => p.id === l.partnerId)) errors.push(`${i + 1}-р мөр: харилцагч олдсонгүй`);
  });
  if (errors.length) fail(400, errors);
  return data.lines.map((l, i) => ({
    id: uid(),
    lineNo: i + 1,
    accountId: l.accountId,
    debit: new Decimal(l.debit).toFixed(2),
    credit: new Decimal(l.credit).toFixed(2),
    description: l.description?.trim() || null,
    partnerId: l.partnerId ?? null,
  }));
}

function createEntry(c: MockCompany, input: JournalEntryInput, createdAt = nowIso()): StoredEntry {
  const lines = buildLines(c, input);
  const entry: StoredEntry = {
    id: uid(),
    number: null,
    date: input.date,
    description: input.description.trim(),
    reference: input.reference?.trim() || null,
    status: 'draft',
    createdAt,
    postedAt: null,
    reversalOfId: null,
    reversedById: null,
    postSeq: null,
    sourceDocumentId: null,
    source: 'manual',
    lines,
  };
  c.entries.push(entry);
  return entry;
}

function assignNumber(c: MockCompany, e: StoredEntry, postedAt: string): void {
  const year = e.date.slice(0, 4);
  const seq = (c.numberSeq[year] ?? 0) + 1;
  c.numberSeq[year] = seq;
  e.number = formatEntryNumber(year, seq);
  e.postedAt = postedAt;
  e.postSeq = ++c.postSeq;
}

function postEntry(c: MockCompany, id: string, postedAt = nowIso()): StoredEntry {
  const e = findEntry(c, id);
  if (e.status !== 'draft') fail(409, 'Зөвхөн ноорог бичилтийг батлах боломжтой');
  const d = e.lines.reduce((a, l) => a.plus(l.debit), new Decimal(0));
  const cr = e.lines.reduce((a, l) => a.plus(l.credit), new Decimal(0));
  if (!d.eq(cr) || d.isZero()) fail(400, 'Дебит, кредитийн нийлбэр тэнцүү байх ёстой');
  const byId = new Map(c.accounts.map((a) => [a.id, a]));
  for (const l of e.lines) {
    const a = byId.get(l.accountId);
    if (!a || a.isGroup || !a.isActive) fail(400, `${a?.code ?? ''} данс руу гүйлгээ бичих боломжгүй`);
  }
  assertOpenPeriod(c, e.date);
  e.status = 'posted';
  assignNumber(c, e, postedAt);
  return e;
}

function reverseEntry(c: MockCompany, id: string, input: ReverseInput, postedAt = nowIso()): StoredEntry {
  const data = parse(ReverseInput, input);
  const orig = findEntry(c, id);
  if (orig.status === 'draft') fail(409, 'Ноорог бичилтийг буцаах боломжгүй. Устгах эсвэл засна уу.');
  if (orig.status === 'reversed') fail(409, 'Энэ бичилт аль хэдийн буцаагдсан байна');
  if (orig.reversalOfId) fail(409, 'Сторно бичилтийг дахин буцаах боломжгүй');
  if (data.date < orig.date) fail(400, 'Буцаалтын огноо эх бичилтийн огнооноос өмнө байж болохгүй');
  assertOpenPeriod(c, data.date);
  const description = (data.description?.trim() || `Сторно: ${orig.number} — ${orig.description}`).slice(0, 500);
  const rev: StoredEntry = {
    id: uid(),
    number: null,
    date: data.date,
    description,
    reference: orig.number,
    status: 'posted',
    createdAt: postedAt,
    postedAt: null,
    reversalOfId: orig.id,
    reversedById: null,
    postSeq: null,
    sourceDocumentId: orig.sourceDocumentId,
    source: orig.source,
    lines: orig.lines.map((l) => ({ ...l, id: uid(), debit: l.credit, credit: l.debit })),
  };
  assignNumber(c, rev, postedAt);
  c.entries.push(rev);
  orig.status = 'reversed';
  orig.reversedById = rev.id;
  arapOnReverse(c, orig, rev, postedAt);
  return rev;
}

/* ---------------- Давтагдах журналын бичилт ---------------- */

type StoredRecurring = RecurringEntryInput & {
  id: string;
  createdAt: string;
  generated: { occurrenceDate: string; journalEntryId: string; createdAt: string }[];
};

const recurringOf = (c: MockCompany): StoredRecurring[] => (c.recurring ??= []);

const lastGenerated = (r: StoredRecurring): string | null =>
  r.generated.reduce<string | null>((m, g) => (m === null || g.occurrenceDate > m ? g.occurrenceDate : m), null);

/** Үүсээгүй давталтууд: lastGeneratedDate-аас хойших, давхардаагүй */
function pendingOccurrences(r: StoredRecurring, upTo: string | null, limit: number): string[] {
  const done = new Set(r.generated.map((g) => g.occurrenceDate));
  return listOccurrences(r, { after: lastGenerated(r), upTo, limit }).filter((d) => !done.has(d));
}

function dueRecurringIn(c: MockCompany, asOf: string): RecurringDueItem[] {
  const out: RecurringDueItem[] = [];
  for (const r of recurringOf(c)) {
    if (!r.isActive) continue;
    const amount = recurringAmount(r);
    for (const d of pendingOccurrences(r, asOf, RECURRING_MAX_DUE_PER_ENTRY)) {
      out.push({ recurringEntryId: r.id, name: r.name, occurrenceDate: d, amount, autoPost: r.autoPost, description: applyPlaceholders(r.description, d) });
    }
  }
  return out.sort((a, b) => a.occurrenceDate.localeCompare(b.occurrenceDate) || a.name.localeCompare(b.name, 'mn'));
}

const recurringAmount = (r: RecurringEntryInput): string => r.lines.reduce((a, l) => a.plus(l.debit), new Decimal(0)).toFixed(2);

function hydrateRecurring(c: MockCompany, r: StoredRecurring): RecurringEntryDetail {
  const byId = new Map(c.accounts.map((a) => [a.id, a]));
  const next = pendingOccurrences(r, null, 1)[0] ?? null;
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    reference: r.reference,
    frequency: r.frequency,
    dayOfMonth: r.dayOfMonth,
    startDate: r.startDate,
    endDate: r.endDate,
    autoPost: r.autoPost,
    isActive: r.isActive,
    amount: recurringAmount(r),
    lines: r.lines.map((l, i) => ({
      lineNo: i + 1,
      accountId: l.accountId,
      accountCode: byId.get(l.accountId)?.code ?? '',
      accountName: byId.get(l.accountId)?.name ?? '',
      debit: new Decimal(l.debit).toFixed(2),
      credit: new Decimal(l.credit).toFixed(2),
      description: l.description,
      partnerId: l.partnerId,
      partnerName: partnerNameOf(c, l.partnerId),
    })),
    nextDate: r.isActive || next ? next : null,
    lastGeneratedDate: lastGenerated(r),
    generatedCount: r.generated.length,
    createdAt: r.createdAt,
    generated: r.generated
      .slice()
      .sort((a, b) => b.occurrenceDate.localeCompare(a.occurrenceDate))
      .map((g) => {
        const e = c.entries.find((x) => x.id === g.journalEntryId);
        return {
          occurrenceDate: g.occurrenceDate,
          journalEntryId: e ? e.id : null,
          number: e?.number ?? null,
          status: e ? e.status : null,
          createdAt: g.createdAt,
        };
      }),
  };
}

/** Аль ч данс/харилцагч олдохгүй бол 400 (журналын мөрийн дүрмээр) */
function validateRecurring(c: MockCompany, input: RecurringEntryInput): RecurringEntryInput {
  const data = parse(RecurringEntryInput, input);
  buildLines(c, {
    date: data.startDate,
    description: data.description,
    lines: data.lines.map((l) => ({ accountId: l.accountId, debit: l.debit, credit: l.credit, ...(l.partnerId ? { partnerId: l.partnerId } : {}) })),
  } as JournalEntryInput);
  return data;
}

function generateRecurringIn(c: MockCompany, input: RecurringGenerateInput, at: string): RecurringGenerateResult {
  const data = parse(RecurringGenerateInput, input);
  const result: RecurringGenerateResult = { created: [], errors: [] };
  const list = recurringOf(c)
    .filter((r) => r.isActive && (!data.ids || data.ids.includes(r.id)))
    .sort((a, b) => a.name.localeCompare(b.name, 'mn'));
  for (const r of list) {
    for (const d of pendingOccurrences(r, data.asOf, RECURRING_MAX_DUE_PER_ENTRY)) {
      // Тус тусдаа "transaction": алдаатай бол үүсгэсэн ноорогийг буцаана
      const before = c.entries.length;
      const snapSeq = { numberSeq: { ...c.numberSeq }, postSeq: c.postSeq };
      try {
        const entry = createEntry(
          c,
          {
            date: d,
            description: applyPlaceholders(r.description, d),
            ...(r.reference ? { reference: r.reference } : {}),
            lines: r.lines.map((l) => ({
              accountId: l.accountId,
              debit: l.debit,
              credit: l.credit,
              ...(l.description ? { description: applyPlaceholders(l.description, d) } : {}),
              ...(l.partnerId ? { partnerId: l.partnerId } : {}),
            })),
          } as JournalEntryInput,
          at,
        );
        if (r.autoPost) postEntry(c, entry.id, at);
        r.generated.push({ occurrenceDate: d, journalEntryId: entry.id, createdAt: at });
        result.created.push({
          recurringEntryId: r.id,
          occurrenceDate: d,
          journalEntryId: entry.id,
          number: entry.number,
          status: entry.status === 'posted' ? 'posted' : 'draft',
        });
      } catch (e) {
        c.entries.length = before;
        c.numberSeq = snapSeq.numberSeq;
        c.postSeq = snapSeq.postSeq;
        const msg = e instanceof Error ? e.message.replaceAll('\n', ', ') : 'Үл мэдэгдэх алдаа';
        result.errors.push({ recurringEntryId: r.id, occurrenceDate: d, message: msg });
        break; // үлдсэн давталтыг алгасна (дараалал алдагдахгүй)
      }
    }
  }
  return result;
}

/**
 * Тайлан, үлдэгдэлд тооцох огноо. Эхний үлдэгдлийн бичилт (болон түүний сторно) огнооныхоо ӨМНӨХ өдрийн
 * эцсийн үлдэгдлийг илэрхийлнэ (гэрээ: 2026-01-01-ний эхний үлдэгдэл → 2025-12-31-ний СБТ, ГБ-ийн эхний үлдэгдэл).
 */
const ledgerDate = (e: StoredEntry): string => (e.source === 'opening' ? addDaysIso(e.date, -1) : e.date);

function ledgerLines(c: MockCompany): LedgerLine[] {
  const out: LedgerLine[] = [];
  for (const e of c.entries) {
    if (e.status === 'draft' || !e.number) continue; // posted + reversed (эх бичилт нь сторнотойгоо хамт тооцогдоно)
    for (const l of e.lines) {
      out.push({
        entryId: e.id,
        entryNumber: e.number,
        date: ledgerDate(e),
        postSeq: e.postSeq ?? 0,
        lineNo: l.lineNo,
        accountId: l.accountId,
        debit: l.debit,
        credit: l.credit,
        description: l.description ?? e.description,
        partnerId: l.partnerId,
      });
    }
  }
  return out;
}

/* ---------------- Авлага / өглөг (arap) ---------------- */

function arapStateOf(c: MockCompany): { settlements: ArapSettlement[] } {
  // Хуучин хадгалагдсан өгөгдөл: тэмдэггүй дансанд стандарт тэмдэг онооно
  for (const a of c.accounts) {
    if (a.partnerLedger === undefined) a.partnerLedger = a.isGroup ? null : a.code === '1201' ? 'receivable' : a.code === '3101' ? 'payable' : null;
  }
  return (c.arap ??= { settlements: [] });
}

function arapLines(c: MockCompany): ArapLine[] {
  const accById = new Map(c.accounts.map((a) => [a.id, a]));
  const invoices = invState(c).invoices;
  const out: ArapLine[] = [];
  for (const e of c.entries) {
    if (e.status === 'draft' || !e.number) continue;
    let document: OpenItemDocument | null = null;
    let dueDate = e.date;
    if (e.sourceDocumentId && e.source === 'invoicing') {
      const inv = invoices.find((i) => i.id === e.sourceDocumentId);
      if (inv) {
        document = { type: inv.kind === 'sales' ? 'sales_invoice' : 'purchase_invoice', id: inv.id, number: inv.number };
        if (inv.journalEntryId === e.id) dueDate = inv.dueDate;
      }
    } else if (e.sourceDocumentId && e.source === 'treasury') {
      const d = c.cashDocs.find((x) => x.id === e.sourceDocumentId);
      if (d) document = { type: d.type === 'receipt' ? 'cash_receipt' : 'cash_payment', id: d.id, number: d.number };
    } else if (e.source === 'inventory') document = { type: 'inventory', id: e.sourceDocumentId, number: null };
    else if (e.source === 'fixed_assets') document = { type: 'fixed_asset', id: e.sourceDocumentId, number: null };
    else if (e.source === 'payroll') document = { type: 'payroll', id: e.sourceDocumentId, number: null };
    for (const l of e.lines) {
      const a = accById.get(l.accountId);
      if (!a?.partnerLedger || !l.partnerId) continue;
      out.push({
        lineId: l.id,
        entryId: e.id,
        entryNumber: e.number,
        source: e.source,
        document,
        date: e.date,
        dueDate,
        partnerId: l.partnerId,
        partnerName: partnerNameOf(c, l.partnerId) ?? '',
        accountId: a.id,
        accountCode: a.code,
        side: a.partnerLedger,
        debit: l.debit,
        credit: l.credit,
        description: l.description ?? e.description,
      });
    }
  }
  return out;
}

const arapItemsIn = (c: MockCompany, asOf: string): OpenItem[] => buildOpenItems(arapLines(c), arapStateOf(c).settlements, asOf);

function arapUnassigned(c: MockCompany): number {
  const ledger = new Set(c.accounts.filter((a) => a.partnerLedger).map((a) => a.id));
  let n = 0;
  for (const e of c.entries) {
    if (e.status === 'draft' || !e.number) continue;
    for (const l of e.lines) if (ledger.has(l.accountId) && !l.partnerId && !new Decimal(l.debit).minus(l.credit).isZero()) n++;
  }
  return n;
}

function arapDetailIn(c: MockCompany, lineId: string, asOf: string): OpenItemDetail {
  const items = arapItemsIn(c, asOf);
  const byId = new Map(items.map((i) => [i.lineId, i]));
  const item = byId.get(lineId);
  if (!item) fail(404, 'Тооцооны мөр олдсонгүй');
  const settlements = arapStateOf(c)
    .settlements.filter((s) => s.debitLineId === lineId || s.creditLineId === lineId)
    .map((s) => {
      const counterpart = byId.get(s.debitLineId === lineId ? s.creditLineId : s.debitLineId);
      return counterpart ? { ...s, counterpart } : null;
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return { ...item, settlements };
}

function arapCandidatesIn(c: MockCompany, lineId: string, asOf: string): OpenItem[] {
  const items = arapItemsIn(c, asOf);
  const item = items.find((i) => i.lineId === lineId);
  if (!item) fail(404, 'Тооцооны мөр олдсонгүй');
  return items.filter(
    (i) => i.status === 'open' && i.partnerId === item.partnerId && i.accountId === item.accountId && i.direction !== item.direction,
  );
}

function createSettlementIn(
  c: MockCompany,
  input: CreateSettlementInput,
  kind: 'manual' | 'auto',
  today: string,
  createdAt = nowIso(),
  items: OpenItem[] = arapItemsIn(c, today),
): ArapSettlement {
  const err = checkSettlement(new Map(items.map((i) => [i.lineId, i])), input);
  if (err) fail(err.status, err.message);
  const d = items.find((i) => i.lineId === input.debitLineId)!;
  const s: ArapSettlement = {
    id: uid(),
    debitLineId: input.debitLineId,
    creditLineId: input.creditLineId,
    partnerId: d.partnerId,
    accountId: d.accountId,
    amount: new Decimal(input.amount).toFixed(2),
    date: today,
    kind,
    createdAt,
    createdByName: null,
  };
  arapStateOf(c).settlements.push(s);
  return s;
}

function autoSettleIn(c: MockCompany, input: AutoSettleInput, today: string): AutoSettleResult {
  const data = parse(AutoSettleInput, input);
  const items = arapItemsIn(c, today).filter(
    (i) => i.side === data.side && i.partnerId === data.partnerId && (!data.accountId || i.accountId === data.accountId),
  );
  const plan = planAutoSettle(items);
  let total = new Decimal(0);
  for (const p of plan) {
    arapStateOf(c).settlements.push({
      id: uid(),
      debitLineId: p.debitLineId,
      creditLineId: p.creditLineId,
      partnerId: p.partnerId,
      accountId: p.accountId,
      amount: p.amount,
      date: today,
      kind: 'auto',
      createdAt: nowIso(),
      createdByName: null,
    });
    total = total.plus(p.amount);
  }
  return { created: plan.length, amount: total.toFixed(2) };
}

/** Бичилтийг сторнодоход: эх мөрийн бусад тулгалтыг устгаж, эх ↔ сторно мөрийг reversal-аар хаана */
function arapOnReverse(c: MockCompany, orig: StoredEntry, rev: StoredEntry, at: string): void {
  const st = arapStateOf(c);
  const accById = new Map(c.accounts.map((a) => [a.id, a]));
  orig.lines.forEach((l, i) => {
    const r = rev.lines[i];
    if (!r || !l.partnerId || !accById.get(l.accountId)?.partnerLedger) return;
    const net = new Decimal(l.debit).minus(l.credit);
    if (net.isZero()) return;
    st.settlements = st.settlements.filter((s) => s.debitLineId !== l.id && s.creditLineId !== l.id);
    st.settlements.push({
      id: uid(),
      debitLineId: net.gt(0) ? l.id : r.id,
      creditLineId: net.gt(0) ? r.id : l.id,
      partnerId: l.partnerId,
      accountId: l.accountId,
      amount: net.abs().toFixed(2),
      date: rev.date,
      kind: 'reversal',
      createdAt: at,
      createdByName: null,
    });
  });
}

function validatePartnerLedger(type: Account['type'], isGroup: boolean, pl: PartnerLedger | null | undefined): void {
  if (!pl) return;
  if (isGroup) fail(400, 'Бүлэг дансыг тооцооны данс болгох боломжгүй');
  if (type !== 'asset' && type !== 'liability') fail(400, 'Зөвхөн хөрөнгө, өр төлбөрийн данс тооцооны данс байж болно');
}

/* ---------------- Банкны хуулга (Iteration 14) ---------------- */

type StoredBankLine = BankStatementLineInput & {
  id: string;
  importId: string;
  cashBankAccountId: string;
  status: BankStatementLineStatus;
  cashDocumentId: string | null;
  hash: string;
};
type StoredBankRule = Omit<BankRule, 'counterAccount' | 'partner'> & { counterAccountId: string | null; partnerId: string | null };
type BankState = {
  profiles: Record<string, BankStatementImportProfile>;
  imports: BankStatementImport[];
  lines: StoredBankLine[];
  rules: StoredBankRule[];
};

const bankStateOf = (c: MockCompany): BankState => (c.bank ??= { profiles: {}, imports: [], lines: [], rules: [] });

function bankSuggestionCtx(c: MockCompany, asOf: string): SugContext {
  const st = bankStateOf(c);
  return {
    partners: c.partners.map((p) => ({ id: p.id, name: p.name, registrationNumber: p.registrationNumber, bankAccounts: p.bankAccounts ?? [] })),
    accounts: c.accounts.map((a) => ({ id: a.id, code: a.code, name: a.name, partnerLedger: a.partnerLedger ?? null })),
    templates: c.templates.map((t) => ({ id: t.id, counterAccountId: t.counterAccountId })),
    rules: st.rules,
    openItems: arapItemsIn(c, asOf).filter((i) => i.status === 'open'),
  };
}

function hydrateBankLine(c: MockCompany, l: StoredBankLine, ctx: SugContext | null): BankStatementLine {
  const doc = l.cashDocumentId ? c.cashDocs.find((d) => d.id === l.cashDocumentId) : undefined;
  return {
    id: l.id,
    importId: l.importId,
    cashBankAccountId: l.cashBankAccountId,
    date: l.date,
    amount: l.amount,
    description: l.description,
    reference: l.reference,
    counterpartyName: l.counterpartyName,
    counterpartyAccount: l.counterpartyAccount,
    status: l.status,
    cashDocument: doc ? { id: doc.id, number: doc.number, status: doc.status } : null,
    suggestion: l.status === 'new' && ctx ? suggestForLine(l, ctx) : null,
  };
}

function findBankLine(c: MockCompany, id: string): StoredBankLine {
  const l = bankStateOf(c).lines.find((x) => x.id === id);
  if (!l) fail(404, 'Банкны хуулгын мөр олдсонгүй');
  return l;
}

function importBankStatementIn(c: MockCompany, input: BankStatementImportInput, createdAt = nowIso()): BankStatementImportResult {
  const data = parse(BankStatementImportInput, input);
  const acc = findCashAccount(c, data.cashBankAccountId);
  if (acc.kind !== 'bank') fail(400, 'Зөвхөн харилцах дансанд хуулга оруулна');
  if (hydrateCashAccount(c, acc).currency) fail(400, 'Одоогоор зөвхөн төгрөгийн харилцах данс дэмжигдэнэ');
  const st = bankStateOf(c);
  const seen = new Set(st.lines.filter((l) => l.cashBankAccountId === acc.id).map((l) => l.hash));
  const importId = uid();
  let created = 0;
  let duplicates = 0;
  for (const l of data.lines) {
    const hash = lineHash(acc.id, l);
    if (seen.has(hash)) {
      duplicates++;
      continue;
    }
    seen.add(hash);
    st.lines.push({ ...l, amount: new Decimal(l.amount).toFixed(2), id: uid(), importId, cashBankAccountId: acc.id, status: 'new', cashDocumentId: null, hash });
    created++;
  }
  st.imports.unshift({ id: importId, cashBankAccountId: acc.id, fileName: data.fileName, lineCount: created, duplicateCount: duplicates, createdAt, createdByName: null });
  return { importId, created, duplicates };
}

/** Мөнгөн баримт үүсгэж батлаад, шаардлагатай бол нээлттэй мөртэй тулгана */
function postBankLineIn(c: MockCompany, id: string, input: PostBankStatementLineInput, today: string): StoredBankLine {
  const data = parse(PostBankStatementLineInput, input);
  const l = findBankLine(c, id);
  if (l.status === 'posted') fail(409, 'Энэ мөр аль хэдийн бүртгэгдсэн байна');
  const amount = new Decimal(l.amount);
  const doc = createCashDocIn(c, {
    type: amount.gt(0) ? 'receipt' : 'payment',
    cashBankAccountId: l.cashBankAccountId,
    date: l.date,
    templateId: data.templateId,
    counterAccountId: data.counterAccountId,
    partnerId: data.partnerId,
    amount: amount.abs().toFixed(2),
    description: data.description,
    personName: null,
  });
  try {
    postCashDocIn(c, doc.id);
  } catch (e) {
    c.cashDocs = c.cashDocs.filter((d) => d.id !== doc.id);
    throw e;
  }
  l.status = 'posted';
  l.cashDocumentId = doc.id;
  if (data.settleLineId) {
    const entry = c.entries.find((e) => e.id === doc.journalEntryId);
    const items = arapItemsIn(c, today);
    const target = items.find((i) => i.lineId === data.settleLineId);
    const own = items.find((i) => entry?.lines.some((el) => el.id === i.lineId) && i.partnerId === data.partnerId && i.accountId === target?.accountId);
    if (!target || target.status !== 'open') fail(404, 'Тулгах нээлттэй мөр олдсонгүй');
    if (own && own.status === 'open' && own.direction !== target.direction) {
      const amt = Decimal.min(own.remaining, target.remaining).toFixed(2);
      const [d, cr] = own.direction === 'debit' ? [own, target] : [target, own];
      createSettlementIn(c, { debitLineId: d.lineId, creditLineId: cr.lineId, amount: amt }, 'manual', today, nowIso(), items);
    }
  }
  const p = data.partnerId ? c.partners.find((x) => x.id === data.partnerId) : undefined;
  const cpAcc = l.counterpartyAccount?.trim();
  if (p && cpAcc && !p.bankAccounts.includes(cpAcc) && p.bankAccounts.length < 20) p.bankAccounts.push(cpAcc);
  return l;
}

function postSuggestedBankLinesIn(c: MockCompany, ids: string[], today: string): BulkPostResult {
  const ctx = bankSuggestionCtx(c, today);
  const skipped: BulkPostResult['skipped'] = [];
  let posted = 0;
  for (const id of ids) {
    const l = bankStateOf(c).lines.find((x) => x.id === id);
    if (!l) {
      skipped.push({ id, reason: 'Мөр олдсонгүй' });
      continue;
    }
    if (l.status !== 'new') {
      skipped.push({ id, reason: 'Төлөв «Шинэ» биш байна' });
      continue;
    }
    const s = suggestForLine(l, ctx);
    if (s.confidence !== 'high' || !s.counterAccount) {
      skipped.push({ id, reason: 'Санал найдвартай (өндөр) биш байна' });
      continue;
    }
    try {
      postBankLineIn(c, id, { templateId: s.templateId, counterAccountId: s.counterAccount.id, partnerId: s.partner?.id ?? null, description: l.description || 'Банкны хуулга', settleLineId: s.openItem?.lineId ?? null }, today);
      posted++;
    } catch (e) {
      skipped.push({ id, reason: e instanceof ApiRequestError ? String(e.message) : 'Алдаа гарлаа' });
    }
  }
  return { posted, skipped };
}

function hydrateBankRule(c: MockCompany, r: StoredBankRule): BankRule {
  const a = r.counterAccountId ? c.accounts.find((x) => x.id === r.counterAccountId) : undefined;
  const p = r.partnerId ? c.partners.find((x) => x.id === r.partnerId) : undefined;
  return {
    id: r.id,
    keyword: r.keyword,
    direction: r.direction,
    templateId: r.templateId,
    counterAccount: a ? { id: a.id, code: a.code, name: a.name } : null,
    partner: p ? { id: p.id, name: p.name } : null,
    priority: r.priority,
    isActive: r.isActive,
  };
}

function saveBankRuleIn(c: MockCompany, id: string | null, input: BankRuleInput): StoredBankRule {
  const d = parse(BankRuleInput, input);
  if (d.templateId && !c.templates.some((t) => t.id === d.templateId)) fail(404, 'Загвар олдсонгүй');
  if (d.counterAccountId && !c.accounts.some((a) => a.id === d.counterAccountId)) fail(404, 'Данс олдсонгүй');
  if (d.partnerId) findPartner(c, d.partnerId);
  const rules = bankStateOf(c).rules;
  if (!id) {
    const r: StoredBankRule = { id: uid(), keyword: d.keyword, direction: d.direction, templateId: d.templateId, counterAccountId: d.counterAccountId, partnerId: d.partnerId, priority: d.priority, isActive: d.isActive };
    rules.push(r);
    return r;
  }
  const r = rules.find((x) => x.id === id);
  if (!r) fail(404, 'Дүрэм олдсонгүй');
  Object.assign(r, { keyword: d.keyword, direction: d.direction, templateId: d.templateId, counterAccountId: d.counterAccountId, partnerId: d.partnerId, priority: d.priority, isActive: d.isActive });
  return r;
}

/* ---------------- Харилцагч ---------------- */

const REGNO_MESSAGE = 'Регистрийн дугаар буруу (байгууллага: 7 оронтой, хувь хүн: УБ12345678)';

function assertUniqueRegNo(c: MockCompany, regNo: string | null | undefined, exceptId?: string): void {
  if (!regNo) return;
  if (c.partners.some((p) => p.id !== exceptId && p.registrationNumber === regNo))
    fail(409, `${regNo} регистрийн дугаартай харилцагч бүртгэлтэй байна`);
}

function createPartnerIn(c: MockCompany, input: CreatePartnerInput, createdAt = nowIso(), isActive = true): Partner {
  const data = parse(CreatePartnerInput, input);
  const regNo = data.registrationNumber || null;
  assertUniqueRegNo(c, regNo);
  c.partnerSeq += 1;
  const partner: Partner = {
    id: uid(),
    code: `Х-${String(c.partnerSeq).padStart(5, '0')}`,
    type: data.type,
    name: data.name,
    registrationNumber: regNo,
    bankAccounts: [...new Set(data.bankAccounts)],
    isVatPayer: data.isVatPayer,
    isCustomer: data.isCustomer,
    isSupplier: data.isSupplier,
    phone: data.phone?.trim() || null,
    email: data.email?.trim() || null,
    address: data.address?.trim() || null,
    note: data.note?.trim() || null,
    isActive,
    createdAt,
  };
  c.partners.push(partner);
  return partner;
}

function findPartner(c: MockCompany, id: string): Partner {
  const p = c.partners.find((x) => x.id === id);
  if (!p) fail(404, 'Харилцагч олдсонгүй');
  return p;
}

/* ---------------- Касс, харилцах ---------------- */

function findCashAccount(c: MockCompany, id: string): StoredCashAccount {
  const a = c.cashAccounts.find((x) => x.id === id);
  if (!a) fail(404, 'Касс / харилцах данс олдсонгүй');
  return a;
}

function hydrateCashAccount(c: MockCompany, a: StoredCashAccount, lines: LedgerLine[] = ledgerLines(c)): CashBankAccount {
  const gl = c.accounts.find((x) => x.id === a.accountId);
  return {
    id: a.id,
    kind: a.kind,
    name: a.name,
    accountId: a.accountId,
    accountCode: gl?.code ?? '',
    accountName: gl?.name ?? '',
    bankName: a.bankName,
    bankAccountNumber: a.bankAccountNumber,
    isActive: a.isActive,
    balance: accountNetBalance(lines, a.accountId, today()).toFixed(2),
  };
}

function createCashAccountIn(c: MockCompany, input: CreateCashBankAccountInput): StoredCashAccount {
  const data = parse(CreateCashBankAccountInput, input);
  const gl = c.accounts.find((a) => a.id === data.accountId);
  if (!gl) fail(400, 'ЕД-ийн данс олдсонгүй');
  if (gl.isGroup || !gl.isActive || gl.type !== 'asset')
    fail(400, `${gl.code} данс тохирохгүй: идэвхтэй, бүлэг биш, хөрөнгийн данс байх ёстой`);
  if (c.cashAccounts.some((a) => a.accountId === gl.id)) fail(409, `${gl.code} дансанд касс / харилцах аль хэдийн холбогдсон байна`);
  const acc: StoredCashAccount = {
    id: uid(),
    kind: data.kind,
    name: data.name,
    accountId: gl.id,
    bankName: data.kind === 'bank' ? data.bankName?.trim() || null : null,
    bankAccountNumber: data.kind === 'bank' ? data.bankAccountNumber?.trim() || null : null,
    isActive: true,
  };
  c.cashAccounts.push(acc);
  return acc;
}

/* ---------------- Гүйлгээний загвар ---------------- */

function hydrateTemplate(c: MockCompany, t: StoredTemplate): TransactionTemplate {
  const acc = c.accounts.find((a) => a.id === t.counterAccountId);
  return { ...t, counterAccountCode: acc?.code ?? '', counterAccountName: acc?.name ?? '' };
}

function assertCounterAccount(c: MockCompany, accountId: string, label = 'Харьцсан данс'): Account {
  const acc = c.accounts.find((a) => a.id === accountId);
  if (!acc) fail(400, `${label} олдсонгүй`);
  if (acc.isGroup) fail(400, `${label}: ${acc.code} бүлэг данс руу гүйлгээ бичих боломжгүй`);
  if (!acc.isActive) fail(400, `${label}: ${acc.code} данс идэвхгүй байна`);
  return acc;
}

function seedTemplates(c: MockCompany): void {
  const byCode = new Map(c.accounts.map((a) => [a.code, a.id]));
  for (const t of TEMPLATE_SEED) {
    const counterAccountId = byCode.get(t.counterCode);
    if (!counterAccountId) continue;
    c.templates.push({
      id: uid(),
      code: t.code,
      name: t.name,
      direction: t.direction,
      counterAccountId,
      requiresPartner: t.requiresPartner ?? false,
      isActive: true,
    });
  }
}

/* ---------------- Мөнгөн баримт ---------------- */

function findCashDoc(c: MockCompany, id: string): StoredCashDoc {
  const d = c.cashDocs.find((x) => x.id === id);
  if (!d) fail(404, 'Мөнгөн баримт олдсонгүй');
  return d;
}

function hydrateCashDoc(c: MockCompany, d: StoredCashDoc): CashDocument {
  const cashAcc = c.cashAccounts.find((a) => a.id === d.cashBankAccountId);
  const counter = c.accounts.find((a) => a.id === d.counterAccountId);
  const entry = d.journalEntryId ? c.entries.find((e) => e.id === d.journalEntryId) : undefined;
  return {
    id: d.id,
    number: d.number,
    type: d.type,
    kind: cashAcc?.kind ?? 'cash',
    cashBankAccountId: d.cashBankAccountId,
    cashBankAccountName: cashAcc?.name ?? '',
    date: d.date,
    templateId: d.templateId,
    counterAccountId: d.counterAccountId,
    counterAccountCode: counter?.code ?? '',
    counterAccountName: counter?.name ?? '',
    partnerId: d.partnerId,
    partnerName: partnerNameOf(c, d.partnerId),
    amount: d.amount,
    description: d.description,
    personName: d.personName,
    status: d.status,
    journalEntryId: d.journalEntryId,
    journalEntryNumber: entry?.number ?? null,
    createdAt: d.createdAt,
  };
}

/** Баримтын өгөгдлийг гэрээний дүрмээр шалгана (хадгалах, батлах үед) */
function validateCashDoc(
  c: MockCompany,
  d: Pick<StoredCashDoc, 'type' | 'cashBankAccountId' | 'templateId' | 'counterAccountId' | 'partnerId'>,
): { cashAcc: StoredCashAccount } {
  const cashAcc = c.cashAccounts.find((a) => a.id === d.cashBankAccountId);
  if (!cashAcc) fail(400, 'Касс / харилцах данс олдсонгүй');
  if (!cashAcc.isActive) fail(400, `«${cashAcc.name}» идэвхгүй байна`);
  assertCounterAccount(c, d.counterAccountId);
  if (d.counterAccountId === cashAcc.accountId) fail(400, 'Харьцсан данс нь касс / харилцахын данстай ижил байж болохгүй');
  if (d.templateId) {
    const t = c.templates.find((x) => x.id === d.templateId);
    if (!t) fail(400, 'Гүйлгээний загвар олдсонгүй');
    if (t.direction !== d.type) fail(400, `«${t.name}» загвар ${d.type === 'receipt' ? 'орлогын' : 'зарлагын'} баримтад тохирохгүй`);
    if (t.requiresPartner && !d.partnerId) fail(400, `«${t.name}» загварт харилцагч заавал сонгоно`);
  }
  if (d.partnerId) {
    const p = c.partners.find((x) => x.id === d.partnerId);
    if (!p) fail(400, 'Харилцагч олдсонгүй');
    if (!p.isActive) fail(400, `«${p.name}» харилцагч идэвхгүй байна`);
  }
  return { cashAcc };
}

function cashDocFields(input: CashDocumentInput) {
  const data = parse(CashDocumentInput, input);
  return {
    type: data.type,
    cashBankAccountId: data.cashBankAccountId,
    date: data.date,
    templateId: data.templateId ?? null,
    counterAccountId: data.counterAccountId,
    partnerId: data.partnerId ?? null,
    amount: new Decimal(data.amount).toFixed(2),
    description: data.description.trim(),
    personName: data.personName?.trim() || null,
  };
}

function createCashDocIn(c: MockCompany, input: CashDocumentInput, createdAt = nowIso()): StoredCashDoc {
  const fields = cashDocFields(input);
  validateCashDoc(c, fields);
  const doc: StoredCashDoc = { id: uid(), number: null, status: 'draft', journalEntryId: null, createdAt, ...fields };
  c.cashDocs.push(doc);
  return doc;
}

/** Кассын үлдэгдэл хасах болохоор бол 400 (гэрээ: зөвхөн касс; харилцахад overdraft байж болно) */
function assertSufficientFunds(c: MockCompany, cashAcc: StoredCashAccount, date: string, amount: string): void {
  if (cashAcc.kind !== 'cash') return;
  const balance = accountNetBalance(ledgerLines(c), cashAcc.accountId, date);
  if (balance.minus(amount).lt(0)) {
    fail(
      400,
      `«${cashAcc.name}»-ийн үлдэгдэл хүрэлцэхгүй байна: ${date}-ны үлдэгдэл ${formatMoney(balance)}, зарлага ${formatMoney(amount)}`,
    );
  }
}

/**
 * Батлах: дугаар олгож, батлагдсан журналын бичилт үүсгэнэ.
 * receipt: Дт касс/харилцах, Кт харьцсан данс;  payment: Дт харьцсан данс, Кт касс/харилцах.
 * Харилцагч харьцсан дансны мөрөнд бичигдэнэ.
 */
function postCashDocIn(c: MockCompany, id: string, postedAt = nowIso()): StoredCashDoc {
  const doc = findCashDoc(c, id);
  if (doc.status !== 'draft') fail(409, 'Зөвхөн ноорог баримтыг батлах боломжтой');
  const { cashAcc } = validateCashDoc(c, doc);
  assertOpenPeriod(c, doc.date);
  const cashGl = c.accounts.find((a) => a.id === cashAcc.accountId);
  if (!cashGl || cashGl.isGroup || !cashGl.isActive) fail(400, `«${cashAcc.name}»-ийн ЕД-ийн данс идэвхгүй байна`);
  if (doc.type === 'payment') assertSufficientFunds(c, cashAcc, doc.date, doc.amount);

  const year = doc.date.slice(0, 4);
  const prefix = cashDocPrefix(cashAcc.kind, doc.type);
  const seqKey = `${prefix}-${year}`;
  const number = formatCashDocNumber(prefix, year, (c.docSeq[seqKey] ?? 0) + 1);

  const cashLine = { accountId: cashAcc.accountId, description: doc.description };
  const counterLine = { accountId: doc.counterAccountId, description: doc.description, partnerId: doc.partnerId };
  const lines =
    doc.type === 'receipt'
      ? [
          { ...cashLine, debit: doc.amount, credit: '0.00' },
          { ...counterLine, debit: '0.00', credit: doc.amount },
        ]
      : [
          { ...counterLine, debit: doc.amount, credit: '0.00' },
          { ...cashLine, debit: '0.00', credit: doc.amount },
        ];
  const entry = createEntry(c, { date: doc.date, description: doc.description, reference: number, lines }, postedAt);
  entry.sourceDocumentId = doc.id;
  entry.source = 'treasury';
  postEntry(c, entry.id, postedAt);

  c.docSeq[seqKey] = (c.docSeq[seqKey] ?? 0) + 1;
  doc.number = number;
  doc.status = 'posted';
  doc.journalEntryId = entry.id;
  return doc;
}

function cancelCashDocIn(c: MockCompany, id: string, input: CancelCashDocumentInput, postedAt = nowIso()): StoredCashDoc {
  const data = parse(CancelCashDocumentInput, input);
  const doc = findCashDoc(c, id);
  if (doc.status === 'draft') fail(409, 'Ноорог баримтыг цуцлах боломжгүй — устгана уу');
  if (doc.status === 'cancelled') fail(409, 'Баримт аль хэдийн цуцлагдсан байна');
  if (data.date < doc.date) fail(400, 'Цуцлах огноо баримтын огнооноос өмнө байж болохгүй');
  if (!doc.journalEntryId) fail(409, 'Баримтад холбогдсон журналын бичилт олдсонгүй');
  const reason = data.reason?.trim();
  reverseEntry(
    c,
    doc.journalEntryId,
    { date: data.date, description: `Цуцлалт: ${doc.number}${reason ? ` — ${reason}` : ` — ${doc.description}`}`.slice(0, 500) },
    postedAt,
  );
  doc.status = 'cancelled';
  return doc;
}

/** Кассын дэвтэрт: ЕД-ийн мөр + баримтын дугаар + бичилтийн харилцагч */
function cashBookSource(c: MockCompany): CashBookSourceLine[] {
  const docById = new Map(c.cashDocs.map((d) => [d.id, d]));
  const out: CashBookSourceLine[] = [];
  for (const e of c.entries) {
    if (e.status === 'draft' || !e.number) continue;
    const doc = e.sourceDocumentId ? docById.get(e.sourceDocumentId) : undefined;
    const partnerId = e.lines.find((l) => l.partnerId)?.partnerId ?? null;
    for (const l of e.lines) {
      out.push({
        entryId: e.id,
        entryNumber: e.number,
        date: ledgerDate(e),
        postSeq: e.postSeq ?? 0,
        lineNo: l.lineNo,
        accountId: l.accountId,
        debit: l.debit,
        credit: l.credit,
        description: l.description ?? e.description,
        partnerId: l.partnerId,
        documentId: doc?.id ?? null,
        documentNumber: doc?.number ?? null,
        partnerName: partnerNameOf(c, partnerId),
      });
    }
  }
  return out;
}

function createTransferIn(c: MockCompany, input: TransferInput, postedAt = nowIso()): StoredEntry {
  const data = parse(TransferInput, input);
  const from = findCashAccount(c, data.fromCashBankAccountId);
  const to = findCashAccount(c, data.toCashBankAccountId);
  if (!from.isActive || !to.isActive) fail(400, 'Идэвхгүй касс / харилцах данс ашиглах боломжгүй');
  assertOpenPeriod(c, data.date);
  assertSufficientFunds(c, from, data.date, data.amount);
  const amount = new Decimal(data.amount).toFixed(2);
  const entry = createEntry(
    c,
    {
      date: data.date,
      description: data.description.trim(),
      lines: [
        { accountId: to.accountId, debit: amount, credit: '0.00', description: `${from.name} → ${to.name}` },
        { accountId: from.accountId, debit: '0.00', credit: amount, description: `${from.name} → ${to.name}` },
      ],
    },
    postedAt,
  );
  entry.source = 'treasury';
  return postEntry(c, entry.id, postedAt);
}

/** Шилжүүлгийн сторно: зөвхөн баримтад холбогдоогүй treasury бичилт; хүлээн авсан касс хасах болохгүй */
function reverseTransferIn(c: MockCompany, entryId: string, input: ReverseTransferInput, postedAt = nowIso()): StoredEntry {
  const data = parse(ReverseTransferInput, input);
  const e = findEntry(c, entryId);
  if (e.source !== 'treasury' || e.reversalOfId) fail(409, 'Энэ бичилт шилжүүлэг биш байна');
  if (e.sourceDocumentId) fail(409, 'Мөнгөн баримтын бичилтийг баримтыг цуцлах замаар буцаана уу');
  if (e.status === 'reversed') fail(409, 'Энэ шилжүүлэг аль хэдийн буцаагдсан байна');
  const receiving = e.lines.find((l) => new Decimal(l.debit).gt(0));
  const receivingAcc = receiving ? c.cashAccounts.find((a) => a.accountId === receiving.accountId) : undefined;
  if (receiving && receivingAcc) assertSufficientFunds(c, receivingAcc, data.date, receiving.debit);
  return reverseEntry(c, e.id, { date: data.date, description: data.description?.trim() || `Шилжүүлгийн сторно: ${e.number} — ${e.description}`.slice(0, 500) }, postedAt);
}

/* ---------------- Борлуулалт, худалдан авалт (invoicing) ---------------- */

const MOCK_TAX_RATES: TaxRate[] = [
  { id: '00000000-0000-4000-8000-000000000010', code: 'VAT', rate: '10.00', effectiveFrom: '2000-01-01', note: 'Нэмэгдсэн өртгийн албан татвар' },
];

/** Mock chart-д НӨАТ-ын данс: 3111 (өглөг), 1203 (авлага) */
const DEFAULT_SETTING_CODES = {
  arAccountId: '1201',
  apAccountId: '3101',
  outputVatAccountId: '3111',
  inputVatAccountId: '1203',
  defaultRevenueAccountId: '6101',
  defaultExpenseAccountId: '7001',
} as const;

function invState(c: MockCompany): InvoicingState {
  c.invoicing ??= { invoices: [], allocations: [], settings: null, seq: {} };
  return c.invoicing;
}

function settingsAccountOf(c: MockCompany, id: string | null | undefined): SettingsAccount | null {
  const a = id ? c.accounts.find((x) => x.id === id) : undefined;
  return a ? { id: a.id, code: a.code, name: a.name } : null;
}

function invoicingSettingsIn(c: MockCompany): StoredInvoicingSettings {
  const st = invState(c);
  if (!st.settings) {
    const byCode = new Map(c.accounts.map((a) => [a.code, a.id]));
    st.settings = Object.fromEntries(
      Object.entries(DEFAULT_SETTING_CODES).map(([k, code]) => [k, byCode.get(code) ?? null]),
    ) as StoredInvoicingSettings;
  }
  return st.settings;
}

function hydrateSettings(c: MockCompany): InvoicingSettings {
  const s = invoicingSettingsIn(c);
  return {
    arAccount: settingsAccountOf(c, s.arAccountId),
    apAccount: settingsAccountOf(c, s.apAccountId),
    outputVatAccount: settingsAccountOf(c, s.outputVatAccountId),
    inputVatAccount: settingsAccountOf(c, s.inputVatAccountId),
    defaultRevenueAccount: settingsAccountOf(c, s.defaultRevenueAccountId),
    defaultExpenseAccount: settingsAccountOf(c, s.defaultExpenseAccountId),
    companyIsVatPayer: c.isVatPayer,
  };
}

function saveInvoicingSettingsIn(c: MockCompany, input: InvoicingSettingsInput): InvoicingSettings {
  const data = parse(InvoicingSettingsInput, input);
  const check = (id: string | null, label: string, types: string[]) => {
    if (!id) return;
    const a = c.accounts.find((x) => x.id === id);
    if (!a) fail(400, `${label}: данс олдсонгүй`);
    if (a.isGroup || !a.isActive) fail(400, `${label}: «${a.code}» данс идэвхгүй эсвэл бүлэг данс байна`);
    if (!types.includes(a.type)) fail(400, `${label}: «${a.code} ${a.name}» дансны төрөл тохирохгүй`);
  };
  check(data.arAccountId, 'Авлагын данс', ['asset']);
  check(data.apAccountId, 'Өглөгийн данс', ['liability']);
  check(data.outputVatAccountId, 'НӨАТ-ын өглөг', ['liability']);
  check(data.inputVatAccountId, 'НӨАТ-ын авлага', ['asset']);
  check(data.defaultRevenueAccountId, 'Анхдагч орлогын данс', ['revenue']);
  check(data.defaultExpenseAccountId, 'Анхдагч зардлын данс', ['expense', 'asset']);
  invState(c).settings = { ...data };
  return hydrateSettings(c);
}

function findInvoice(c: MockCompany, kind: InvoiceKind, id: string): StoredInvoice {
  const inv = invState(c).invoices.find((x) => x.id === id && x.kind === kind);
  if (!inv) fail(404, 'Нэхэмжлэх олдсонгүй');
  return inv;
}

const activeAllocations = (c: MockCompany, invoiceId: string): StoredAllocation[] =>
  invState(c).allocations.filter(
    (a) => a.invoiceId === invoiceId && c.cashDocs.find((d) => d.id === a.cashDocumentId)?.status === 'posted',
  );

function hydrateAllocation(c: MockCompany, a: StoredAllocation): PaymentAllocation {
  const doc = findCashDoc(c, a.cashDocumentId);
  const inv = invState(c).invoices.find((x) => x.id === a.invoiceId)!;
  return {
    id: a.id,
    cashDocumentId: doc.id,
    cashDocumentNumber: doc.number,
    cashDocumentDate: doc.date,
    cashDocumentType: doc.type,
    cashDocumentStatus: doc.status,
    invoiceId: inv.id,
    invoiceKind: inv.kind,
    invoiceNumber: inv.number,
    invoiceDate: inv.date,
    partnerId: inv.partnerId,
    amount: a.amount,
    isActive: doc.status === 'posted',
    createdAt: a.createdAt,
  };
}

function invoiceTotals(inv: StoredInvoice) {
  return {
    net: sumMoney(inv.lines.map((l) => l.net)),
    vat: sumMoney(inv.lines.map((l) => l.vat)),
    total: sumMoney(inv.lines.map((l) => l.total)),
  };
}

function summarizeInvoice(c: MockCompany, inv: StoredInvoice): InvoiceSummary {
  const t = invoiceTotals(inv);
  const paid = sumMoney(activeAllocations(c, inv.id).map((a) => a.amount));
  const partner = c.partners.find((p) => p.id === inv.partnerId);
  const entry = inv.journalEntryId ? c.entries.find((e) => e.id === inv.journalEntryId) : undefined;
  const posted = inv.status === 'posted';
  return {
    id: inv.id,
    kind: inv.kind,
    number: inv.number,
    status: inv.status,
    partnerId: inv.partnerId,
    partnerName: partner?.name ?? '',
    partnerRegistrationNumber: partner?.registrationNumber ?? null,
    date: inv.date,
    dueDate: inv.dueDate,
    reference: inv.reference,
    supplierInvoiceNumber: inv.supplierInvoiceNumber,
    netAmount: t.net,
    vatAmount: t.vat,
    totalAmount: t.total,
    paidAmount: paid,
    outstanding: posted ? new Decimal(t.total).minus(paid).toFixed(2) : '0.00',
    paymentStatus: posted ? paymentStatusOf(t.total, paid) : 'unpaid',
    journalEntryId: inv.journalEntryId,
    journalEntryNumber: entry?.number ?? null,
    createdAt: inv.createdAt,
  };
}

function itemRefOf(c: MockCompany, itemId: string) {
  const it = stockState(c).items.find((x) => x.id === itemId);
  return it ? { id: it.id, code: it.code, name: it.name, unit: it.unit } : null;
}

function hydrateInvoice(c: MockCompany, inv: StoredInvoice): Invoice {
  const wh = inv.warehouseId ? stockState(c).warehouses.find((w) => w.id === inv.warehouseId) : undefined;
  const doc = inv.inventoryDocId ? stockState(c).docs.find((d) => d.id === inv.inventoryDocId) : undefined;
  const byId = new Map(c.accounts.map((a) => [a.id, a]));
  return {
    ...summarizeInvoice(c, inv),
    description: inv.description,
    warehouse: wh ? { id: wh.id, code: wh.code, name: wh.name } : null,
    inventoryDocument: doc ? { id: doc.id, number: doc.number, status: doc.status } : null,
    lines: inv.lines.map((l, i) => ({
      id: l.id,
      lineNo: i + 1,
      description: l.description,
      accountId: l.accountId,
      accountCode: byId.get(l.accountId)?.code ?? '',
      accountName: byId.get(l.accountId)?.name ?? '',
      quantity: l.quantity,
      unitPrice: l.unitPrice,
      vatTreatment: l.vatTreatment,
      item: l.itemId ? itemRefOf(c, l.itemId) : null,
      vatRate: l.vatRate,
      netAmount: l.net,
      vatAmount: l.vat,
      totalAmount: l.total,
    })),
    partyAccountId: inv.partyAccountId,
    vatDeductible: inv.vatDeductible,
    reversalEntryId: inv.reversalEntryId,
    cancelDate: inv.cancelDate,
    cancelReason: inv.cancelReason,
    postedAt: inv.postedAt,
    allocations: invState(c)
      .allocations.filter((a) => a.invoiceId === inv.id)
      .map((a) => hydrateAllocation(c, a)),
  };
}

/** Мөрүүдийг гэрээний дүрмээр шалгаж, дүнг тооцно */
function buildInvoiceLines(c: MockCompany, kind: InvoiceKind, date: string, lines: InvoiceLineInput[]): StoredInvoiceLine[] {
  const errors: string[] = [];
  lines.forEach((l, i) => {
    const a = c.accounts.find((x) => x.id === l.accountId);
    const n = `${i + 1}-р мөр`;
    if (l.itemId) {
      const it = stockState(c).items.find((x) => x.id === l.itemId);
      if (!it) errors.push(`${n}: бараа олдсонгүй`);
      else if (!it.isActive) errors.push(`${n}: «${it.name}» бараа идэвхгүй байна`);
      if (kind === 'purchase') {
        if (it && !(it.inventoryAccountId ?? inventorySettingsIn(c).inventoryAccountId)) errors.push(`${n}: бараа материалын данс тохируулаагүй байна`);
        if (!c.isVatPayer && l.vatTreatment !== 'none') errors.push(`${n}: НӨАТ төлөгч биш компанид зөвхөн «НӨАТ-гүй» сонгоно`);
        return;
      }
    }
    if (!a) errors.push(`${n}: данс олдсонгүй`);
    else if (a.isGroup || !a.isActive) errors.push(`${n}: ${a.code} данс идэвхгүй эсвэл бүлэг данс байна`);
    else if (kind === 'sales' && a.type !== 'revenue') errors.push(`${n}: ${a.code} данс орлогын данс биш байна`);
    else if (kind === 'purchase' && a.type !== 'expense' && a.type !== 'asset')
      errors.push(`${n}: ${a.code} данс зардал эсвэл хөрөнгийн данс биш байна`);
    if (!c.isVatPayer && l.vatTreatment !== 'none') errors.push(`${n}: НӨАТ төлөгч биш компанид зөвхөн «НӨАТ-гүй» сонгоно`);
  });
  const rate = vatRateOn(MOCK_TAX_RATES, date);
  if (lines.some((l) => l.vatTreatment === 'standard') && rate === null) errors.push(`${date} огноонд хүчинтэй НӨАТ-ын хувь олдсонгүй`);
  if (errors.length) fail(400, errors);
  const calc = computeLines(lines, rate);
  return lines.map((l, i) => ({
    id: uid(),
    description: l.description.trim(),
    itemId: l.itemId ?? null,
    accountId:
      kind === 'purchase' && l.itemId
        ? (stockState(c).items.find((x) => x.id === l.itemId)?.inventoryAccountId ?? inventorySettingsIn(c).inventoryAccountId ?? l.accountId)
        : l.accountId,
    quantity: new Decimal(l.quantity).toFixed(4).replace(/\.?0+$/, ''),
    unitPrice: new Decimal(l.unitPrice).toFixed(2),
    vatTreatment: l.vatTreatment,
    vatRate: calc.lines[i].vatRate,
    net: calc.lines[i].net,
    vat: calc.lines[i].vat,
    total: calc.lines[i].total,
  }));
}

function invoiceFields(c: MockCompany, kind: InvoiceKind, input: SalesInvoiceInput | PurchaseInvoiceInput) {
  const data = parse(kind === 'sales' ? SalesInvoiceInput : PurchaseInvoiceInput, input) as PurchaseInvoiceInput;
  const partner = c.partners.find((p) => p.id === data.partnerId);
  if (!partner) fail(400, 'Харилцагч олдсонгүй');
  if (!partner.isActive) fail(400, `«${partner.name}» харилцагч идэвхгүй байна`);
  if (kind === 'sales' && !partner.isCustomer) fail(400, `«${partner.name}» харилцагч худалдан авагч биш байна`);
  if (kind === 'purchase' && !partner.isSupplier) fail(400, `«${partner.name}» харилцагч нийлүүлэгч биш байна`);
  const dueDate = data.dueDate || data.date;
  if (dueDate < data.date) fail(400, 'Төлөх хугацаа нэхэмжлэхийн огнооноос өмнө байж болохгүй');
  const hasItem = data.lines.some((l) => l.itemId);
  if (hasItem && !stockState(c).warehouses.some((w) => w.id === data.warehouseId)) fail(400, 'Агуулах олдсонгүй');
  return {
    warehouseId: hasItem ? data.warehouseId : null,
    partnerId: data.partnerId,
    date: data.date,
    dueDate,
    reference: data.reference?.trim() || null,
    description: data.description?.trim() || null,
    supplierInvoiceNumber: kind === 'purchase' ? data.supplierInvoiceNumber?.trim() || null : null,
    lines: buildInvoiceLines(c, kind, data.date, data.lines),
  };
}

function createInvoiceIn(c: MockCompany, kind: InvoiceKind, input: SalesInvoiceInput | PurchaseInvoiceInput, createdAt = nowIso()): StoredInvoice {
  const inv: StoredInvoice = {
    id: uid(),
    kind,
    number: null,
    status: 'draft',
    ...invoiceFields(c, kind, input),
    journalEntryId: null,
    partyAccountId: null,
    vatDeductible: kind === 'sales' ? true : c.isVatPayer,
    reversalEntryId: null,
    cancelDate: null,
    cancelReason: null,
    postedAt: null,
    createdAt,
  };
  invState(c).invoices.push(inv);
  return inv;
}

/** Бараатай мөр байвал бараа материалын баримт үүсгэж батлана (алдаа гарвал баримтыг буцаана) */
function postInvoiceInventory(c: MockCompany, inv: StoredInvoice, lines: StoredInvoiceLine[], kind: InvoiceKind): StoredInvDoc | null {
  const itemLines = lines.filter((l) => l.itemId);
  if (itemLines.length === 0 || !inv.warehouseId) return null;
  const st = stockState(c);
  const settings = inventorySettingsIn(c);
  const sales = kind === 'sales';
  if (sales && !settings.cogsAccountId) fail(400, 'Борлуулалтын өртгийн данс тохируулаагүй байна');
  const deductible = kind === 'sales' ? true : c.isVatPayer;
  const costOf = (l: StoredInvoiceLine) => (deductible ? l.net : new Decimal(l.net).plus(l.vat).toFixed(2));
  const doc = createInvDocIn(c, {
    type: sales ? 'issue' : 'receipt',
    date: inv.date,
    warehouseId: inv.warehouseId,
    toWarehouseId: null,
    partnerId: sales ? null : inv.partnerId,
    // Орлогод харьцсан данс заавал (бичилт үүсэхгүй тул утга чухал биш)
    counterAccountId: sales ? settings.cogsAccountId : (inv.lines[0]?.accountId ?? settings.inventoryAccountId),
    description: '',
    lines: itemLines.map((l) => ({
      itemId: l.itemId!,
      quantity: l.quantity,
      unitCost: sales ? null : new Decimal(costOf(l)).div(l.quantity).toDecimalPlaces(6).toString(),
      countedQuantity: null,
      description: null,
    })),
  } as InventoryDocumentInput);
  doc.sourceInvoiceId = inv.id;
  try {
    postInvDocIn(c, doc.id);
  } catch (e) {
    st.docs = st.docs.filter((d) => d.id !== doc.id);
    throw e;
  }
  if (!sales) {
    // Бараа материалын дүн = мөрийн Дт дүн (журналтай яг тэнцүү)
    const mv = st.movements.filter((m) => m.documentId === doc.id);
    itemLines.forEach((l, i) => {
      doc.lines[i].amount = costOf(l);
      if (mv[i]) mv[i].amount = costOf(l);
    });
  }
  return doc;
}

function postInvoiceIn(c: MockCompany, kind: InvoiceKind, id: string, postedAt = nowIso()): StoredInvoice {
  const inv = findInvoice(c, kind, id);
  if (inv.status !== 'draft') fail(409, 'Зөвхөн ноорог нэхэмжлэхийг батлах боломжтой');
  const st = invState(c);
  const settings = invoicingSettingsIn(c);
  const partyId = kind === 'sales' ? settings.arAccountId : settings.apAccountId;
  const vatId = kind === 'sales' ? settings.outputVatAccountId : settings.inputVatAccountId;
  if (!partyId || !vatId) fail(400, 'Борлуулалтын тохиргоо дутуу байна — авлага, өглөг, НӨАТ-ын дансыг тохируулна уу');
  // Хувь, дүнг батлах огноогоор дахин тооцно
  const lines = buildInvoiceLines(
    c,
    kind,
    inv.date,
    inv.lines.map((l) => ({ description: l.description, accountId: l.accountId, quantity: l.quantity, unitPrice: l.unitPrice, vatTreatment: l.vatTreatment, itemId: l.itemId })),
  );
  assertOpenPeriod(c, inv.date);
  const invDoc = postInvoiceInventory(c, inv, lines, kind);
  inv.lines = lines;
  if (invDoc) inv.inventoryDocId = invDoc.id;
  const t = invoiceTotals(inv);
  const vat = new Decimal(t.vat);
  const partnerName = partnerNameOf(c, inv.partnerId) ?? '';
  const year = inv.date.slice(0, 4);
  const seqKey = `${invoicePrefix(kind)}-${year}`;
  const number = formatInvoiceNumber(kind, year, (st.seq[seqKey] ?? 0) + 1);
  inv.vatDeductible = kind === 'sales' ? true : c.isVatPayer;

  const entryLines: JournalEntryInput['lines'] =
    kind === 'sales'
      ? [
          { accountId: partyId, debit: t.total, credit: '0.00', partnerId: inv.partnerId, description: `${number} ${partnerName}` },
          ...inv.lines.map((l) => ({ accountId: l.accountId, debit: '0.00', credit: l.net, description: l.description })),
          ...(vat.gt(0) ? [{ accountId: vatId, debit: '0.00', credit: t.vat, description: `НӨАТ ${number}` }] : []),
        ]
      : [
          ...inv.lines.map((l) => ({
            accountId: l.accountId,
            debit: inv.vatDeductible ? l.net : new Decimal(l.net).plus(l.vat).toFixed(2),
            credit: '0.00',
            description: l.description,
          })),
          ...(vat.gt(0) && inv.vatDeductible ? [{ accountId: vatId, debit: t.vat, credit: '0.00', description: `НӨАТ ${number}` }] : []),
          { accountId: partyId, debit: '0.00', credit: t.total, partnerId: inv.partnerId, description: `${number} ${partnerName}` },
        ];
  const entry = createEntry(
    c,
    { date: inv.date, description: `${InvoiceKindLabel[kind]} ${number} — ${partnerName}`.slice(0, 500), reference: number, lines: entryLines },
    postedAt,
  );
  entry.source = 'invoicing';
  entry.sourceDocumentId = inv.id;
  postEntry(c, entry.id, postedAt);

  st.seq[seqKey] = (st.seq[seqKey] ?? 0) + 1;
  inv.number = number;
  inv.status = 'posted';
  inv.journalEntryId = entry.id;
  inv.partyAccountId = partyId;
  inv.postedAt = postedAt;
  return inv;
}

function cancelInvoiceIn(c: MockCompany, kind: InvoiceKind, id: string, input: CancelInvoiceInput, postedAt = nowIso()): StoredInvoice {
  const data = parse(CancelInvoiceInput, input);
  const inv = findInvoice(c, kind, id);
  if (inv.status === 'draft') fail(409, 'Ноорог нэхэмжлэхийг цуцлах боломжгүй — устгана уу');
  if (inv.status === 'cancelled') fail(409, 'Нэхэмжлэх аль хэдийн цуцлагдсан байна');
  if (data.date < inv.date) fail(400, 'Цуцлах огноо нэхэмжлэхийн огнооноос өмнө байж болохгүй');
  if (activeAllocations(c, inv.id).length > 0) {
    fail(409, 'Төлбөрийн тулгалттай нэхэмжлэхийг цуцлах боломжгүй. Эхлээд тулгалтыг хасна уу');
  }
  if (!inv.journalEntryId) fail(409, 'Нэхэмжлэхэд холбогдсон журналын бичилт олдсонгүй');
  const reason = data.reason?.trim();
  const linkedDoc = inv.inventoryDocId ? stockState(c).docs.find((d) => d.id === inv.inventoryDocId) : undefined;
  if (linkedDoc && linkedDoc.status === 'posted') cancelInvDocIn(c, linkedDoc.id, { date: data.date, reason: reason ?? '' }, postedAt);
  const rev = reverseEntry(
    c,
    inv.journalEntryId,
    { date: data.date, description: `Цуцлалт: ${inv.number}${reason ? ` — ${reason}` : ''}`.slice(0, 500) },
    postedAt,
  );
  rev.reference = inv.number;
  // Гэрээ: нэхэмжлэх цуцлагдахад e-barimt баримтыг автоматаар буцаана
  for (const r of ebState(c).receipts) {
    if (r.sourceId === inv.id && r.status !== 'returned') Object.assign(r, { status: 'returned', returnedAt: postedAt });
  }
  inv.status = 'cancelled';
  inv.reversalEntryId = rev.id;
  inv.cancelDate = data.date;
  inv.cancelReason = reason || null;
  return inv;
}

/* ---------------- e-barimt ---------------- */

function ebState(c: MockCompany): EbarimtState {
  c.ebarimt ??= { settings: null, receipts: [], seq: 0 };
  return c.ebarimt;
}

const ebSettingsOf = (c: MockCompany): EbarimtSettings => ebState(c).settings ?? { ...DEFAULT_EBARIMT_SETTINGS };

/** PosAPI-д илгээж үр дүнг баримтад тусгана (хүрэхгүй бол failed + error) */
function applyPosResult(c: MockCompany, r: Receipt, now: string): void {
  const st = ebState(c);
  st.seq += 1;
  r.attempts += 1;
  const res = simulatePos(ebSettingsOf(c), r.type, st.seq);
  if (res.ok) {
    Object.assign(r, { status: 'issued', ddtd: res.ddtd, lottery: res.lottery, qrData: res.qrData, error: null, issuedAt: now });
  } else {
    Object.assign(r, { status: 'failed', error: res.error });
  }
}

function issueReceiptIn(c: MockCompany, input: IssueReceiptInput, now = nowIso()): Receipt {
  const data = parse(IssueReceiptInput, input);
  const st = ebState(c);
  if (!ebSettingsOf(c).enabled) fail(409, 'e-barimt идэвхжээгүй байна — Тохиргоо хэсгээс идэвхжүүлнэ үү');
  const inv = findInvoice(c, 'sales', data.invoiceId);
  if (inv.status !== 'posted') fail(409, 'Зөвхөн батлагдсан борлуулалтын нэхэмжлэхэд баримт хэвлэнэ');
  if (st.receipts.some((r) => r.sourceId === inv.id && isActiveReceipt(r))) {
    fail(409, 'Энэ нэхэмжлэхэд идэвхтэй e-barimt баримт байна');
  }
  const buyer = resolveBuyer(c.partners.find((p) => p.id === inv.partnerId), data.customerTin);
  const t = invoiceTotals(inv);
  const r: Receipt = {
    id: uid(),
    sourceType: 'sales_invoice',
    sourceId: inv.id,
    sourceNumber: inv.number,
    type: buyer.type,
    customerTin: buyer.customerTin,
    consumerNo: buyer.type === 'B2C_RECEIPT' ? data.consumerNo || null : null,
    totalAmount: t.total,
    vatAmount: t.vat,
    cityTaxAmount: '0.00',
    status: 'pending',
    ddtd: null,
    lottery: null,
    qrData: null,
    error: null,
    attempts: 0,
    issuedAt: null,
    returnedAt: null,
    createdAt: now,
  };
  applyPosResult(c, r, now);
  st.receipts.unshift(r);
  return r;
}

function findReceipt(c: MockCompany, id: string): Receipt {
  const r = ebState(c).receipts.find((x) => x.id === id);
  if (!r) fail(404, 'e-barimt баримт олдсонгүй');
  return r;
}

function returnReceiptIn(c: MockCompany, id: string, now = nowIso()): Receipt {
  const r = findReceipt(c, id);
  const blocked = returnBlocker(r);
  if (blocked) fail(409, blocked);
  if (/fail/i.test(ebSettingsOf(c).posApiBaseUrl)) fail(502, 'PosAPI-д холбогдож чадсангүй');
  r.status = 'returned';
  r.returnedAt = now;
  return r;
}

function retryReceiptIn(c: MockCompany, id: string, now = nowIso()): Receipt {
  const r = findReceipt(c, id);
  const blocked = retryBlocker(r);
  if (blocked) fail(409, blocked);
  applyPosResult(c, r, now);
  return r;
}

function createAllocationIn(c: MockCompany, input: AllocationInput, createdAt = nowIso()): StoredAllocation {
  const data = parse(AllocationInput, input);
  const st = invState(c);
  const inv = st.invoices.find((x) => x.id === data.invoiceId);
  if (!inv) fail(404, 'Нэхэмжлэх олдсонгүй');
  const doc = c.cashDocs.find((d) => d.id === data.cashDocumentId);
  if (!doc) fail(404, 'Мөнгөн баримт олдсонгүй');
  if (inv.status !== 'posted') fail(409, 'Зөвхөн батлагдсан нэхэмжлэхэд төлбөр тулгана');
  if (doc.status !== 'posted') fail(409, 'Зөвхөн батлагдсан мөнгөн баримтыг тулгана');
  if (!doc.partnerId || doc.partnerId !== inv.partnerId) fail(400, 'Мөнгөн баримт, нэхэмжлэхийн харилцагч ижил байх ёстой');
  if ((inv.kind === 'sales') !== (doc.type === 'receipt')) {
    fail(400, inv.kind === 'sales' ? 'Борлуулалтын нэхэмжлэхэд зөвхөн орлогын баримт тулгана' : 'Худалдан авалтын нэхэмжлэхэд зөвхөн зарлагын баримт тулгана');
  }
  if (doc.counterAccountId !== inv.partyAccountId) {
    fail(400, 'Мөнгөн баримтын харьцсан данс нэхэмжлэхийн авлага/өглөгийн дансаас өөр байна');
  }
  const docAllocated = sumMoney(st.allocations.filter((a) => a.cashDocumentId === doc.id).map((a) => a.amount));
  const unallocated = new Decimal(doc.amount).minus(docAllocated);
  const outstanding = new Decimal(summarizeInvoice(c, inv).outstanding);
  const amount = new Decimal(data.amount);
  if (amount.gt(unallocated)) fail(400, `Дүн баримтын тулгагдаагүй үлдэгдлээс (${formatMoney(unallocated)}) их байна`);
  if (amount.gt(outstanding)) fail(400, `Дүн нэхэмжлэхийн үлдэгдлээс (${formatMoney(outstanding)}) их байна`);
  const alloc: StoredAllocation = { id: uid(), cashDocumentId: doc.id, invoiceId: inv.id, amount: amount.toFixed(2), createdAt };
  st.allocations.push(alloc);
  return alloc;
}

function unallocatedPaymentsIn(c: MockCompany, partnerId: string, kind: InvoiceKind): UnallocatedPayment[] {
  const st = invState(c);
  const type = kind === 'sales' ? 'receipt' : 'payment';
  return c.cashDocs
    .filter((d) => d.status === 'posted' && d.type === type && d.partnerId === partnerId)
    .map((d) => {
      const allocated = sumMoney(st.allocations.filter((a) => a.cashDocumentId === d.id).map((a) => a.amount));
      return {
        cashDocumentId: d.id,
        number: d.number ?? '',
        date: d.date,
        type: d.type,
        cashBankAccountName: c.cashAccounts.find((a) => a.id === d.cashBankAccountId)?.name ?? '',
        counterAccountId: d.counterAccountId,
        description: d.description,
        amount: d.amount,
        allocatedAmount: allocated,
        unallocatedAmount: new Decimal(d.amount).minus(allocated).toFixed(2),
      };
    })
    .filter((p) => new Decimal(p.unallocatedAmount).gt(0))
    .sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number));
}

function agingIn(c: MockCompany, q: AgingQuery): AgingReport {
  const data = parse(AgingQuery, q);
  const sources: AgingSource[] = [];
  for (const inv of invState(c).invoices) {
    if (inv.kind !== data.kind || inv.status !== 'posted') continue;
    if (data.partnerId && inv.partnerId !== data.partnerId) continue;
    const s = summarizeInvoice(c, inv);
    sources.push({
      invoiceId: inv.id,
      number: inv.number ?? '',
      partnerId: inv.partnerId,
      partnerName: s.partnerName,
      registrationNumber: s.partnerRegistrationNumber,
      date: inv.date,
      dueDate: inv.dueDate,
      totalAmount: s.totalAmount,
      outstanding: s.outstanding,
    });
  }
  return buildAgingReport(data.kind, data.asOf, sources);
}

function vatRegisterIn(c: MockCompany, q: VatRegisterQuery): VatRegister {
  const data = parse(VatRegisterQuery, q);
  const from = `${data.year}-${String(data.month).padStart(2, '0')}-01`;
  const to = endOfMonth(data.year, data.month);
  const sources: VatSourceInvoice[] = invState(c)
    .invoices.filter((i) => i.status !== 'draft')
    .map((i) => {
      const p = c.partners.find((x) => x.id === i.partnerId);
      return {
        invoiceId: i.id,
        kind: i.kind,
        number: i.number ?? '',
        date: i.date,
        partnerName: p?.name ?? '',
        partnerRegistrationNumber: p?.registrationNumber ?? null,
        supplierInvoiceNumber: i.supplierInvoiceNumber,
        status: i.status as 'posted' | 'cancelled',
        cancelDate: i.cancelDate,
        vatDeductible: i.vatDeductible,
        lines: i.lines.map((l) => ({ vatTreatment: l.vatTreatment, net: l.net, vat: l.vat })),
      };
    });
  return buildVatRegister(data.year, data.month, from, to, sources);
}

function statementIn(c: MockCompany, q: StatementQuery): StatementOfAccount {
  const data = parse(StatementQuery, q);
  const partner = c.partners.find((p) => p.id === data.partnerId);
  if (!partner) fail(404, 'Харилцагч олдсонгүй');
  const account = c.accounts.find((a) => a.id === data.accountId);
  if (!account) fail(404, 'Данс олдсонгүй');
  if (data.from > data.to) fail(400, 'Эхлэх огноо дуусах огнооноос хойш байж болохгүй');
  const st = invState(c);
  type Row = { e: StoredEntry; l: StoredLine; date: string };
  const rows: Row[] = [];
  for (const e of c.entries) {
    if (e.status === 'draft' || !e.number) continue;
    for (const l of e.lines) {
      if (l.accountId === data.accountId && l.partnerId === data.partnerId) rows.push({ e, l, date: ledgerDate(e) });
    }
  }
  rows.sort((a, b) => a.date.localeCompare(b.date) || (a.e.postSeq ?? 0) - (b.e.postSeq ?? 0) || a.l.lineNo - b.l.lineNo);
  const net = (r: Row) => new Decimal(r.l.debit).minus(r.l.credit);
  const opening = rows.filter((r) => r.date < data.from).reduce((a, r) => a.plus(net(r)), new Decimal(0));
  let running = opening;
  const lines: StatementLine[] = [];
  for (const r of rows.filter((x) => x.date >= data.from && x.date <= data.to)) {
    running = running.plus(net(r));
    const src = r.e.source;
    const reversal = !!r.e.reversalOfId;
    const kind: AccountStatementLineKind =
      src === 'invoicing' ? (reversal ? 'invoice_cancel' : 'invoice') : src === 'treasury' ? (reversal ? 'payment_cancel' : 'payment') : src === 'opening' ? 'opening' : 'journal';
    let documentNumber: string | null = null;
    let allocatedInvoices: string[] = [];
    if (kind === 'invoice' || kind === 'invoice_cancel') {
      documentNumber = st.invoices.find((i) => i.id === r.e.sourceDocumentId)?.number ?? null;
    } else if (kind === 'payment' || kind === 'payment_cancel') {
      documentNumber = c.cashDocs.find((d) => d.id === r.e.sourceDocumentId)?.number ?? null;
      allocatedInvoices = [
        ...new Set(
          st.allocations
            .filter((a) => a.cashDocumentId === r.e.sourceDocumentId)
            .map((a) => st.invoices.find((i) => i.id === a.invoiceId)?.number)
            .filter((n): n is string => !!n),
        ),
      ];
    }
    lines.push({
      date: r.date,
      entryId: r.e.id,
      entryNumber: r.e.number!,
      kind,
      documentId: kind === 'journal' || kind === 'opening' ? null : r.e.sourceDocumentId,
      documentNumber,
      description: r.l.description ?? r.e.description,
      debit: r.l.debit,
      credit: r.l.credit,
      balance: running.toFixed(2),
      allocatedInvoices,
    });
  }
  const split = (v: Decimal) => ({ debit: v.gt(0) ? v.toFixed(2) : '0.00', credit: v.lt(0) ? v.abs().toFixed(2) : '0.00' });
  const o = split(opening);
  const cl = split(running);
  return {
    partner: { id: partner.id, name: partner.name, registrationNumber: partner.registrationNumber },
    account: { id: account.id, code: account.code, name: account.name },
    from: data.from,
    to: data.to,
    openingDebit: o.debit,
    openingCredit: o.credit,
    lines,
    totalDebit: sumMoney(lines.map((l) => l.debit)),
    totalCredit: sumMoney(lines.map((l) => l.credit)),
    closingDebit: cl.debit,
    closingCredit: cl.credit,
  };
}

/* ---------------- Бараа материал (inventory) ---------------- */

const INV_DEFAULT_CODES = { inventory: '1301', cogs: '7001', shortage: '7001', surplus: '6201' } as const;

function stockState(c: MockCompany): InventoryState {
  c.inventory ??= { settings: null, warehouses: [], items: [], docs: [], movements: [], seq: {}, mseq: 0 };
  return c.inventory;
}

/** Тохиргоо анх хэрэглэхэд стандарт данс, "01 Үндсэн агуулах"-тайгаар үүснэ */
function inventorySettingsIn(c: MockCompany): StoredInventorySettings {
  const st = stockState(c);
  if (!st.settings) {
    const byCode = new Map(c.accounts.map((a) => [a.code, a.id]));
    if (st.warehouses.length === 0) st.warehouses.push({ id: uid(), code: '01', name: 'Үндсэн агуулах', isActive: true });
    st.settings = {
      costingMethod: 'weighted_average',
      inventoryAccountId: byCode.get(INV_DEFAULT_CODES.inventory) ?? null,
      cogsAccountId: byCode.get(INV_DEFAULT_CODES.cogs) ?? null,
      shortageAccountId: byCode.get(INV_DEFAULT_CODES.shortage) ?? null,
      surplusAccountId: byCode.get(INV_DEFAULT_CODES.surplus) ?? null,
      defaultWarehouseId: st.warehouses[0]?.id ?? null,
    };
  }
  return st.settings;
}

function hydrateInventorySettings(c: MockCompany): InventorySettings {
  const s = inventorySettingsIn(c);
  return {
    costingMethod: s.costingMethod,
    hasMovements: stockState(c).movements.length > 0,
    inventoryAccount: settingsAccountOf(c, s.inventoryAccountId),
    cogsAccount: settingsAccountOf(c, s.cogsAccountId),
    shortageAccount: settingsAccountOf(c, s.shortageAccountId),
    surplusAccount: settingsAccountOf(c, s.surplusAccountId),
    defaultWarehouseId: s.defaultWarehouseId,
  };
}

function saveInventorySettingsIn(c: MockCompany, input: InventorySettingsInput): InventorySettings {
  const data = parse(InventorySettingsInput, input);
  const s = inventorySettingsIn(c);
  const st = stockState(c);
  if (data.costingMethod !== s.costingMethod && st.movements.length > 0) {
    fail(409, 'Бараа материалын хөдөлгөөн гарсан тул өртөг тооцох аргыг өөрчлөх боломжгүй');
  }
  for (const id of [data.inventoryAccountId, data.cogsAccountId, data.shortageAccountId, data.surplusAccountId]) {
    const a = c.accounts.find((x) => x.id === id);
    if (!a) fail(400, 'Данс олдсонгүй');
    if (a.isGroup || !a.isActive) fail(400, `${a.code} данс руу гүйлгээ бичих боломжгүй`);
  }
  if (data.defaultWarehouseId && !st.warehouses.some((w) => w.id === data.defaultWarehouseId)) fail(400, 'Агуулах олдсонгүй');
  Object.assign(s, data);
  return hydrateInventorySettings(c);
}

function saveWarehouseIn(c: MockCompany, id: string | null, input: WarehouseInput): Warehouse {
  inventorySettingsIn(c);
  const data = parse(WarehouseInput, input);
  const st = stockState(c);
  if (st.warehouses.some((w) => w.id !== id && w.code.toLowerCase() === data.code.toLowerCase())) {
    fail(409, `${data.code} кодтой агуулах бүртгэлтэй байна`);
  }
  if (id) {
    const w = st.warehouses.find((x) => x.id === id);
    if (!w) fail(404, 'Агуулах олдсонгүй');
    Object.assign(w, data);
    return { ...w };
  }
  const w: Warehouse = { id: uid(), ...data };
  st.warehouses.push(w);
  return { ...w };
}

function itemBalanceQty(c: MockCompany, itemId: string): string {
  return balanceOf(stockState(c).movements, itemId, null).qty.toString();
}

function hydrateItem(c: MockCompany, it: StoredItem): Item {
  const st = stockState(c);
  const { inventoryAccountId, ...rest } = it;
  return {
    ...rest,
    inventoryAccount: settingsAccountOf(c, inventoryAccountId),
    quantityOnHand: itemBalanceQty(c, it.id),
    hasMovements: st.movements.some((m) => m.itemId === it.id),
  };
}

function saveItemIn(c: MockCompany, id: string | null, input: ItemInput): StoredItem {
  inventorySettingsIn(c);
  const data = parse(ItemInput, input);
  const st = stockState(c);
  if (st.items.some((i) => i.id !== id && i.code.toLowerCase() === data.code.toLowerCase())) {
    fail(409, `${data.code} кодтой бараа бүртгэлтэй байна`);
  }
  if (data.inventoryAccountId) {
    const a = c.accounts.find((x) => x.id === data.inventoryAccountId);
    if (!a || a.isGroup || !a.isActive) fail(400, 'Бараа материалын данс буруу байна');
  }
  const fields = {
    code: data.code,
    name: data.name,
    type: data.type,
    unit: data.unit,
    barcode: data.barcode || null,
    inventoryAccountId: data.inventoryAccountId,
    salesPrice: data.salesPrice,
    isActive: data.isActive,
  };
  if (id) {
    const it = st.items.find((x) => x.id === id);
    if (!it) fail(404, 'Бараа олдсонгүй');
    if (it.unit !== fields.unit && st.movements.some((m) => m.itemId === id)) {
      fail(409, 'Хөдөлгөөнтэй барааны хэмжих нэгжийг өөрчлөх боломжгүй');
    }
    Object.assign(it, fields);
    return it;
  }
  const it: StoredItem = { id: uid(), ...fields };
  st.items.push(it);
  return it;
}

const invDocPrefix = (t: InventoryDocumentType): string => InventoryDocumentPrefix[t];

function findInvDoc(c: MockCompany, id: string): StoredInvDoc {
  const d = stockState(c).docs.find((x) => x.id === id);
  if (!d) fail(404, 'Баримт олдсонгүй');
  return d;
}

function assertNotInvoiceDoc(d: StoredInvDoc): void {
  if (d.sourceInvoiceId) fail(409, 'Нэхэмжлэхээс үүссэн баримт — нэхэмжлэхээр удирдана (нэхэмжлэхийг цуцлахад хамт цуцлагдана)');
}

function hydrateInvDoc(c: MockCompany, d: StoredInvDoc): InventoryDocument {
  const st = stockState(c);
  const wh = (id: string) => {
    const w = st.warehouses.find((x) => x.id === id);
    return { id, code: w?.code ?? '', name: w?.name ?? '' };
  };
  const lines = d.lines.map((l, i) => {
    const it = st.items.find((x) => x.id === l.itemId);
    const draftAmount = d.type === 'receipt' && l.unitCost ? lineAmount(l.quantity, l.unitCost).toFixed(2) : null;
    return {
      id: l.id,
      lineNo: i + 1,
      itemId: l.itemId,
      itemCode: it?.code ?? '',
      itemName: it?.name ?? '',
      unit: it?.unit ?? '',
      quantity: l.quantity,
      countedQuantity: l.countedQuantity,
      systemQuantity: l.systemQuantity,
      unitCost: d.status === 'draft' ? l.unitCost : (l.resultUnitCost ?? l.unitCost),
      amount: d.status === 'draft' ? draftAmount : l.amount,
      description: l.description,
    };
  });
  const amounts = lines.map((l) => l.amount).filter((a): a is string => a !== null);
  const total = d.type === 'transfer' || amounts.length === 0 ? null : sumMoney(d.type === 'adjustment' ? amounts.map((a) => new Decimal(a).abs().toFixed(2)) : amounts);
  return {
    id: d.id,
    type: d.type,
    number: d.number,
    date: d.date,
    status: d.status,
    warehouse: wh(d.warehouseId),
    toWarehouse: d.toWarehouseId ? wh(d.toWarehouseId) : null,
    partner: d.partnerId ? { id: d.partnerId, name: partnerNameOf(c, d.partnerId) ?? '' } : null,
    description: d.description,
    totalAmount: d.status === 'draft' && d.type !== 'receipt' ? null : total,
    lineCount: d.lines.length,
    counterAccount: settingsAccountOf(c, d.counterAccountId),
    lines,
    journalEntryId: d.journalEntryId,
    reversalEntryId: d.reversalEntryId,
    postedAt: d.postedAt,
    cancelledAt: d.cancelledAt,
    sourceInvoice: sourceInvoiceOf(c, d),
    isOpening: d.isOpening === true,
  };
}

function sourceInvoiceOf(c: MockCompany, d: StoredInvDoc) {
  const inv = d.sourceInvoiceId ? invState(c).invoices.find((x) => x.id === d.sourceInvoiceId) : undefined;
  return inv ? { id: inv.id, kind: inv.kind, number: inv.number } : null;
}

function invDocFields(c: MockCompany, input: InventoryDocumentInput) {
  inventorySettingsIn(c);
  const data = parse(InventoryDocumentInput, input);
  const st = stockState(c);
  const wh = st.warehouses.find((w) => w.id === data.warehouseId);
  if (!wh) fail(400, 'Агуулах олдсонгүй');
  if (!wh.isActive) fail(400, `«${wh.name}» агуулах идэвхгүй байна`);
  if (data.type === 'transfer') {
    const to = st.warehouses.find((w) => w.id === data.toWarehouseId);
    if (!to) fail(400, 'Хүлээн авах агуулах олдсонгүй');
    if (!to.isActive) fail(400, `«${to.name}» агуулах идэвхгүй байна`);
  }
  if (data.counterAccountId && (data.type === 'receipt' || data.type === 'issue')) {
    const a = c.accounts.find((x) => x.id === data.counterAccountId);
    if (!a || a.isGroup || !a.isActive) fail(400, 'Харьцсан данс буруу байна');
  }
  if (data.partnerId && data.type === 'receipt' && !c.partners.some((p) => p.id === data.partnerId)) fail(400, 'Харилцагч олдсонгүй');
  data.lines.forEach((l, i) => {
    const it = st.items.find((x) => x.id === l.itemId);
    if (!it) fail(400, `${i + 1}-р мөр: бараа олдсонгүй`);
    if (!it.isActive) fail(400, `${i + 1}-р мөр: «${it.name}» бараа идэвхгүй байна`);
  });
  const isRcpt = data.type === 'receipt';
  const isAdj = data.type === 'adjustment';
  return {
    type: data.type,
    date: data.date,
    warehouseId: data.warehouseId,
    toWarehouseId: data.type === 'transfer' ? data.toWarehouseId : null,
    partnerId: isRcpt ? data.partnerId : null,
    counterAccountId: isRcpt || data.type === 'issue' ? data.counterAccountId : null,
    description: data.description,
    lines: data.lines.map((l) => ({
      id: uid(),
      itemId: l.itemId,
      quantity: isAdj ? '0' : l.quantity,
      unitCost: isRcpt || isAdj ? l.unitCost : null,
      countedQuantity: isAdj ? l.countedQuantity : null,
      description: l.description,
      systemQuantity: null,
      resultUnitCost: null,
      amount: null,
    })),
  };
}

function createInvDocIn(c: MockCompany, input: InventoryDocumentInput, createdAt = nowIso()): StoredInvDoc {
  const doc: StoredInvDoc = {
    id: uid(),
    number: null,
    status: 'draft',
    journalEntryId: null,
    reversalEntryId: null,
    postedAt: null,
    cancelledAt: null,
    createdAt,
    ...invDocFields(c, input),
  };
  stockState(c).docs.push(doc);
  return doc;
}

function updateInvDocIn(c: MockCompany, id: string, input: InventoryDocumentInput): StoredInvDoc {
  const doc = findInvDoc(c, id);
  if (doc.status !== 'draft') fail(409, 'Зөвхөн ноорог баримтыг засах боломжтой');
  Object.assign(doc, invDocFields(c, input));
  return doc;
}

function postInvDocIn(c: MockCompany, id: string, postedAt = nowIso()): StoredInvDoc {
  const doc = findInvDoc(c, id);
  if (doc.status !== 'draft') fail(409, 'Зөвхөн ноорог баримтыг батлах боломжтой');
  const st = stockState(c);
  const settings = inventorySettingsIn(c);
  assertOpenPeriod(c, doc.date);
  const itemOf = (itemId: string) => st.items.find((x) => x.id === itemId);
  const plan = planPosting({
    type: doc.type,
    date: doc.date,
    warehouseId: doc.warehouseId,
    toWarehouseId: doc.toWarehouseId,
    lines: doc.lines.map((l) => ({ itemId: l.itemId, quantity: l.quantity, unitCost: l.unitCost, countedQuantity: l.countedQuantity })),
    movements: st.movements,
    cancelledDocIds: new Set(st.docs.filter((d) => d.status === 'cancelled').map((d) => d.id)),
    itemLabel: (itemId) => itemOf(itemId)?.name ?? itemId,
  });

  // Журнал: бараа материалын данс бүрээр бүлэглэнэ
  const acctOf = (itemId: string) => itemOf(itemId)?.inventoryAccountId ?? settings.inventoryAccountId;
  const sums = new Map<string, Decimal>();
  for (const j of plan.journal) {
    const acc = acctOf(j.itemId);
    if (!acc) fail(400, 'Бараа материалын данс тохируулаагүй байна');
    const k = `${j.kind}|${acc}`;
    sums.set(k, (sums.get(k) ?? new Decimal(0)).plus(j.amount));
  }
  const entryLines: JournalEntryInput['lines'] = [];
  const need = (v: string | null, label: string): string => v ?? fail(400, `${label} данс тохируулаагүй байна`);
  let counterTotal = new Decimal(0);
  for (const [k, amt] of sums) {
    if (amt.isZero()) continue;
    const [kind, acc] = k.split('|');
    const a = amt.toFixed(2);
    if (kind === 'in') entryLines.push({ accountId: acc, debit: a, credit: '0.00' });
    else if (kind === 'out') entryLines.push({ accountId: acc, debit: '0.00', credit: a });
    else if (kind === 'shortage') {
      entryLines.push({ accountId: acc, debit: '0.00', credit: a });
      entryLines.push({ accountId: need(settings.shortageAccountId, 'Тооллогын дутагдлын'), debit: a, credit: '0.00' });
    } else {
      entryLines.push({ accountId: acc, debit: a, credit: '0.00' });
      entryLines.push({ accountId: need(settings.surplusAccountId, 'Тооллогын илүүдлийн'), debit: '0.00', credit: a });
    }
    counterTotal = counterTotal.plus(amt);
  }
  if (doc.type === 'receipt' && counterTotal.gt(0)) {
    entryLines.push({ accountId: doc.counterAccountId!, debit: '0.00', credit: counterTotal.toFixed(2), partnerId: doc.partnerId });
  } else if (doc.type === 'issue' && counterTotal.gt(0)) {
    entryLines.push({ accountId: doc.counterAccountId!, debit: counterTotal.toFixed(2), credit: '0.00' });
  }

  const year = doc.date.slice(0, 4);
  const prefix = invDocPrefix(doc.type);
  const seqKey = `${prefix}-${year}`;
  const number = `${prefix}-${year}-${String((st.seq[seqKey] ?? 0) + 1).padStart(5, '0')}`;

  let entryId: string | null = null;
  if (doc.type !== 'transfer' && entryLines.length > 0 && !(doc.sourceInvoiceId && doc.type === 'receipt')) {
    const entry = createEntry(
      c,
      { date: doc.date, description: `${InventoryDocumentTypeLabel[doc.type]} ${number}${doc.description ? ` — ${doc.description}` : ''}`.slice(0, 500), reference: number, lines: entryLines },
      postedAt,
    );
    entry.source = 'inventory';
    entry.sourceDocumentId = doc.id;
    postEntry(c, entry.id, postedAt);
    entryId = entry.id;
  }

  st.seq[seqKey] = (st.seq[seqKey] ?? 0) + 1;
  for (const m of plan.movements) {
    st.movements.push({
      id: uid(),
      seq: ++st.mseq,
      documentId: doc.id,
      documentNumber: number,
      documentType: doc.type,
      reversal: false,
      date: doc.date,
      description: doc.description || InventoryDocumentTypeLabel[doc.type],
      ...m,
    });
  }
  doc.lines.forEach((l, i) => {
    const r = plan.lines[i];
    l.systemQuantity = r.systemQuantity;
    l.resultUnitCost = r.unitCost;
    l.amount = r.amount;
    if (doc.type === 'adjustment') l.quantity = r.quantity;
  });
  doc.number = number;
  doc.status = 'posted';
  doc.journalEntryId = entryId;
  doc.postedAt = postedAt;
  return doc;
}

function cancelInvDocIn(c: MockCompany, id: string, input: CancelInventoryDocumentInput, postedAt = nowIso()): StoredInvDoc {
  const data = parse(CancelInventoryDocumentInput, input);
  const doc = findInvDoc(c, id);
  const st = stockState(c);
  if (doc.status === 'draft') fail(409, 'Ноорог баримтыг цуцлах боломжгүй — устгана уу');
  if (doc.status === 'cancelled') fail(409, 'Баримт аль хэдийн цуцлагдсан байна');
  if (data.date < doc.date) fail(400, 'Цуцлах огноо баримтын огнооноос өмнө байж болохгүй');
  assertOpenPeriod(c, data.date);
  const cancelled = new Set(st.docs.filter((d) => d.status === 'cancelled').map((d) => d.id));
  assertLatest(st.movements, doc.id, cancelled);
  const reason = data.reason?.trim();
  if (doc.journalEntryId) {
    const rev = reverseEntry(
      c,
      doc.journalEntryId,
      { date: data.date, description: `Цуцлалт: ${doc.number}${reason ? ` — ${reason}` : ''}`.slice(0, 500) },
      postedAt,
    );
    rev.reference = doc.number;
    doc.reversalEntryId = rev.id;
  }
  for (const m of st.movements.filter((x) => x.documentId === doc.id && !x.reversal)) {
    st.movements.push({
      ...m,
      id: uid(),
      seq: ++st.mseq,
      reversal: true,
      date: data.date,
      quantity: new Decimal(m.quantity).negated().toString(),
      amount: new Decimal(m.amount).negated().toFixed(2),
      description: `Цуцлалт: ${doc.number}`,
    });
  }
  doc.status = 'cancelled';
  doc.cancelledAt = postedAt;
  return doc;
}

function invDocSummary(c: MockCompany, d: StoredInvDoc): InventoryDocumentSummary {
  const { counterAccount: _a, lines: _l, journalEntryId: _j, reversalEntryId: _r, postedAt: _p, cancelledAt: _c, ...summary } = hydrateInvDoc(c, d);
  void [_a, _l, _j, _r, _p, _c];
  return summary;
}

/** Эхний үлдэгдлийн баримт үүсгэнэ: журналгүй, шууд posted, хөдөлгөөн үүсгэнэ */
export function createOpeningInvDocIn(c: MockCompany, input: InventoryOpeningInput, postedAt = nowIso()): StoredInvDoc {
  inventorySettingsIn(c);
  const data = parse(InventoryOpeningInput, input);
  const st = stockState(c);
  const wh = st.warehouses.find((w) => w.id === data.warehouseId);
  if (!wh) fail(400, 'Агуулах олдсонгүй');
  if (!wh.isActive) fail(400, `«${wh.name}» агуулах идэвхгүй байна`);
  if (!periodFor(c, data.date)) fail(400, `${data.date} огноонд тохирох тайлант үе бүртгэгдээгүй байна`);
  const cancelled = new Set(st.docs.filter((d) => d.status === 'cancelled').map((d) => d.id));
  data.lines.forEach((l, i) => {
    const it = st.items.find((x) => x.id === l.itemId);
    if (!it) fail(400, `${i + 1}-р мөр: бараа олдсонгүй`);
    if (!it.isActive) fail(400, `${i + 1}-р мөр: «${it.name}» бараа идэвхгүй байна`);
    if (st.movements.some((m) => m.itemId === l.itemId && m.warehouseId === data.warehouseId && !cancelled.has(m.documentId))) {
      fail(409, `«${it.name}» бараа энэ агуулахад өмнө нь хөдөлгөөнтэй тул эхний үлдэгдэл оруулах боломжгүй`);
    }
  });
  const year = data.date.slice(0, 4);
  const seqKey = `ОР-${year}`;
  const number = `ОР-${year}-${String((st.seq[seqKey] ?? 0) + 1).padStart(5, '0')}`;
  st.seq[seqKey] = (st.seq[seqKey] ?? 0) + 1;
  const id = uid();
  const lines = data.lines.map((l) => {
    const amount = lineAmount(l.quantity, l.unitCost).toFixed(2);
    return { id: uid(), itemId: l.itemId, quantity: l.quantity, unitCost: l.unitCost, countedQuantity: null, description: null, systemQuantity: '0', resultUnitCost: l.unitCost, amount };
  });
  for (const l of lines) {
    st.movements.push({
      id: uid(),
      seq: ++st.mseq,
      documentId: id,
      documentNumber: number,
      documentType: 'receipt',
      reversal: false,
      date: data.date,
      description: data.description || 'Эхний үлдэгдэл',
      itemId: l.itemId,
      warehouseId: data.warehouseId,
      quantity: l.quantity,
      amount: l.amount,
      unitCost: unitCostOf(l.amount, l.quantity),
    });
  }
  const doc: StoredInvDoc = {
    id,
    type: 'receipt',
    number,
    status: 'posted',
    date: data.date,
    warehouseId: data.warehouseId,
    toWarehouseId: null,
    partnerId: null,
    counterAccountId: null,
    description: data.description || 'Эхний үлдэгдэл',
    lines,
    journalEntryId: null,
    reversalEntryId: null,
    postedAt,
    cancelledAt: null,
    createdAt: postedAt,
    isOpening: true,
  };
  st.docs.push(doc);
  return doc;
}

export function openingOverviewIn(c: MockCompany): InventoryOpeningOverview {
  const st = stockState(c);
  const settings = inventorySettingsIn(c);
  const opening = st.docs.filter((d) => d.isOpening);
  const stock = new Map<string, Decimal>();
  const add = (k: string, v: Decimal.Value) => stock.set(k, (stock.get(k) ?? new Decimal(0)).plus(v));
  if (settings.inventoryAccountId) add(settings.inventoryAccountId, 0);
  for (const d of opening.filter((x) => x.status !== 'cancelled')) {
    for (const l of d.lines) {
      const acc = st.items.find((x) => x.id === l.itemId)?.inventoryAccountId ?? settings.inventoryAccountId;
      if (acc) add(acc, l.amount ?? 0);
    }
  }
  const entry = activeOpeningEntry(c);
  const reconciliation = [...stock]
    .map(([accountId, amt]) => {
      const ledger = (entry?.lines ?? []).filter((l) => l.accountId === accountId).reduce((a, l) => a.plus(l.debit).minus(l.credit), new Decimal(0));
      return { account: settingsAccountOf(c, accountId)!, stockAmount: amt.toFixed(2), ledgerAmount: ledger.toFixed(2), difference: amt.minus(ledger).toFixed(2) };
    })
    .filter((r) => r.account)
    .sort((a, b) => a.account.code.localeCompare(b.account.code));
  const documents = opening
    .slice()
    .sort((a, b) => (a.date === b.date ? b.createdAt.localeCompare(a.createdAt) : a.date < b.date ? 1 : -1))
    .map((d) => invDocSummary(c, d));
  return { documents, reconciliation, ledgerOpeningDate: entry?.date ?? null };
}

function listInvDocsIn(c: MockCompany, q: InventoryDocListQuery): Paginated<InventoryDocumentSummary> {
  const st = stockState(c);
  inventorySettingsIn(c);
  const search = q.search?.trim().toLowerCase();
  const rows = st.docs
    .filter((d) => {
      if (q.type && d.type !== q.type) return false;
      if (q.status && d.status !== q.status) return false;
      if (q.warehouseId && d.warehouseId !== q.warehouseId && d.toWarehouseId !== q.warehouseId) return false;
      if (q.itemId && !d.lines.some((l) => l.itemId === q.itemId)) return false;
      if (q.from && d.date < q.from) return false;
      if (q.to && d.date > q.to) return false;
      if (search && !(d.number ?? '').toLowerCase().includes(search) && !d.description.toLowerCase().includes(search)) return false;
      return true;
    })
    .sort((a, b) => (a.date === b.date ? b.createdAt.localeCompare(a.createdAt) : a.date < b.date ? 1 : -1));
  const page = paginate(rows, q.page, q.pageSize);
  return { ...page, items: page.items.map((d) => invDocSummary(c, d)) };
}

const stockItemRefs = (c: MockCompany) => stockState(c).items.map((i) => ({ id: i.id, code: i.code, name: i.name, unit: i.unit }));

/** Demo компанийн бараа, агуулах, баримтууд (баримтууд жинхэнэ батлах логикоор дамжина) */
function seedDemoInventory(c: MockCompany): void {
  const settings = inventorySettingsIn(c);
  const st = stockState(c);
  const main = st.warehouses[0].id;
  const branch = saveWarehouseIn(c, null, { code: '02', name: 'Салбар агуулах', isActive: true }).id;
  settings.defaultWarehouseId = main;
  const mk = (code: string, name: string, unit: string, price: string | null, type: 'goods' | 'material' = 'goods') =>
    saveItemIn(c, null, { code, name, type, unit, barcode: null, inventoryAccountId: null, salesPrice: price, isActive: true }).id;
  const notebook = mk('БР-001', 'Дэвтэр A4, 96 хуудас', 'ш', '2800.00');
  const pen = mk('БР-002', 'Бал үзэг', 'ш', '600.00');
  const cement = mk('МТ-001', 'Цемент M400', 'кг', '650.00', 'material');
  const byCode = new Map(c.accounts.map((a) => [a.code, a.id]));
  const payable = byCode.get('3101')!;
  const cogs = byCode.get('7001')!;
  const at = (d: string) => `${d}T12:00:00.000Z`;
  const run = (d: string, input: Omit<InventoryDocumentInput, 'date' | 'description'> & { description?: string }, post = true) => {
    const doc = createInvDocIn(c, { description: '', ...input, date: d } as InventoryDocumentInput, at(d));
    if (post) postInvDocIn(c, doc.id, at(d));
  };
  const line = (itemId: string, quantity: string, unitCost: string | null = null, countedQuantity: string | null = null) => ({
    itemId,
    quantity,
    unitCost,
    countedQuantity,
    description: null,
  });
  const base = { toWarehouseId: null, partnerId: null, counterAccountId: null };
  run('2026-11-03', { ...base, type: 'receipt', warehouseId: main, counterAccountId: payable, description: 'Анхны орлого', lines: [line(notebook, '100', '1800'), line(pen, '500', '350'), line(cement, '1000', '420')] });
  run('2026-11-10', { ...base, type: 'receipt', warehouseId: main, counterAccountId: payable, description: 'Нэмэлт худалдан авалт', lines: [line(notebook, '50', '2000')] });
  run('2026-11-15', { ...base, type: 'issue', warehouseId: main, counterAccountId: cogs, description: 'Борлуулалтын зарлага', lines: [line(notebook, '30')] });
  run('2026-11-18', { ...base, type: 'transfer', warehouseId: main, toWarehouseId: branch, description: 'Салбарт шилжүүлэв', lines: [line(pen, '100')] });
  run('2026-11-28', { ...base, type: 'adjustment', warehouseId: main, description: 'Сарын тооллого (ноорог)', lines: [line(cement, '0', null, '990')] }, false);
  run('2026-12-01', { ...base, type: 'receipt', warehouseId: main, counterAccountId: payable, description: 'Захиалсан бараа (ноорог)', lines: [line(pen, '200', '360')] }, false);
}

/* ---------------- Үндсэн хөрөнгө (fixed assets) ---------------- */

const lastDayOf = (year: number, month: number): string => `${periodOf(year, month)}-${String(new Date(year, month, 0).getDate()).padStart(2, '0')}`;
const monthEnd = (period: string): string => lastDayOf(Number(period.slice(0, 4)), Number(period.slice(5, 7)));

function faState(c: MockCompany): FaState {
  c.fixedAssets ??= { settings: null, categories: [], assets: [], runs: [] };
  const st = c.fixedAssets;
  if (!st.settings) {
    const byCode = new Map(c.accounts.map((a) => [a.code, a.id]));
    st.settings = { gainAccountId: byCode.get('6201') ?? null, lossAccountId: byCode.get('7107') ?? null };
    // Mock-ийн дансны төлөвлөгөөнд байгаа хамгийн ойр дансууд: 2101–2104, хуримтлагдсан элэгдэл 2109, зардал 7106
    const defs: [string, string, boolean, number, number][] = [
      ['2101', 'Барилга, байгууламж', false, 600, 480],
      ['2102', 'Тээврийн хэрэгсэл', false, 120, 120],
      ['2103', 'Тавилга, эд хогшил', false, 120, 120],
      ['2104', 'Компьютер, дагалдах хэрэгсэл', false, 60, 36],
    ];
    for (const [code, name, isIntangible, life, taxLife] of defs) {
      const assetAccountId = byCode.get(code);
      const accumulatedAccountId = byCode.get('2109');
      const expenseAccountId = byCode.get('7106');
      if (!assetAccountId || !accumulatedAccountId || !expenseAccountId) continue;
      st.categories.push({
        id: uid(),
        code,
        name,
        isIntangible,
        assetAccountId,
        accumulatedAccountId,
        expenseAccountId,
        defaultMethod: 'straight_line',
        defaultUsefulLifeMonths: life,
        taxUsefulLifeMonths: taxLife,
        isActive: true,
      });
    }
  }
  return st;
}

const faAccount = (c: MockCompany, id: string, label: string): string => {
  const a = c.accounts.find((x) => x.id === id);
  if (!a || a.isGroup) fail(400, `${label}: данс олдсонгүй эсвэл бүлгийн данс байна`);
  return a.id;
};

function hydrateFaSettings(c: MockCompany): FixedAssetSettings {
  const s = faState(c).settings!;
  return { gainAccount: settingsAccountOf(c, s.gainAccountId), lossAccount: settingsAccountOf(c, s.lossAccountId) };
}

function saveFaSettingsIn(c: MockCompany, input: FixedAssetSettingsInput): FixedAssetSettings {
  const data = parse(FixedAssetSettingsInput, input);
  const st = faState(c);
  st.settings = { gainAccountId: faAccount(c, data.gainAccountId, 'Олзын данс'), lossAccountId: faAccount(c, data.lossAccountId, 'Гарзын данс') };
  return hydrateFaSettings(c);
}

function hydrateFaCategory(c: MockCompany, cat: FaCategory): AssetCategory {
  const { assetAccountId, accumulatedAccountId, expenseAccountId, ...rest } = cat;
  const need = (id: string): SettingsAccount => settingsAccountOf(c, id) ?? { id, code: '?', name: '?' };
  return {
    ...rest,
    assetAccount: need(assetAccountId),
    accumulatedAccount: need(accumulatedAccountId),
    expenseAccount: need(expenseAccountId),
    activeAssetCount: faState(c).assets.filter((a) => a.categoryId === cat.id && a.status === 'active').length,
  };
}

function saveFaCategoryIn(c: MockCompany, id: string | null, input: AssetCategoryInput): AssetCategory {
  const data = parse(AssetCategoryInput, input);
  const st = faState(c);
  const code = data.code.trim();
  if (st.categories.some((x) => x.id !== id && x.code === code)) fail(409, `"${code}" кодтой ангилал аль хэдийн байна`);
  const fields = {
    code,
    name: data.name.trim(),
    isIntangible: data.isIntangible,
    assetAccountId: faAccount(c, data.assetAccountId, 'Хөрөнгийн данс'),
    accumulatedAccountId: faAccount(c, data.accumulatedAccountId, 'Хуримтлагдсан элэгдлийн данс'),
    expenseAccountId: faAccount(c, data.expenseAccountId, 'Элэгдлийн зардлын данс'),
    defaultMethod: data.defaultMethod,
    defaultUsefulLifeMonths: data.defaultUsefulLifeMonths,
    taxUsefulLifeMonths: data.taxUsefulLifeMonths,
    isActive: data.isActive,
  };
  if (!id) {
    const cat: FaCategory = { id: uid(), ...fields };
    st.categories.push(cat);
    return hydrateFaCategory(c, cat);
  }
  const cat = st.categories.find((x) => x.id === id);
  if (!cat) fail(404, 'Ангилал олдсонгүй');
  const hasActive = st.assets.some((a) => a.categoryId === id && a.status === 'active');
  if (hasActive && (cat.assetAccountId !== fields.assetAccountId || cat.accumulatedAccountId !== fields.accumulatedAccountId || cat.expenseAccountId !== fields.expenseAccountId)) {
    fail(409, 'Идэвхтэй хөрөнгөтэй ангиллын дансыг өөрчлөх боломжгүй');
  }
  Object.assign(cat, fields);
  return hydrateFaCategory(c, cat);
}

function findFaAsset(c: MockCompany, id: string): FaAsset {
  const a = faState(c).assets.find((x) => x.id === id);
  if (!a) fail(404, 'Хөрөнгө олдсонгүй');
  return a;
}

const faCategoryOf = (c: MockCompany, a: FaAsset): FaCategory => faState(c).categories.find((x) => x.id === a.categoryId) ?? fail(404, 'Ангилал олдсонгүй');

/** Бодогдсон (posted) run-уудын мөрүүд: хөрөнгө → сар → дүн */
function faPosted(c: MockCompany, assetId: string): Map<string, { amount: string; taxAmount: string }> {
  const out = new Map<string, { amount: string; taxAmount: string }>();
  for (const r of faState(c).runs) {
    if (r.status !== 'posted') continue;
    const l = r.lines.find((x) => x.assetId === assetId);
    if (l) out.set(periodOf(r.year, r.month), { amount: l.amount, taxAmount: l.taxAmount });
  }
  return out;
}

function faAccumulated(c: MockCompany, a: FaAsset, upTo?: string): { acc: Decimal; tax: Decimal } {
  let acc = new Decimal(a.openingAccumulatedDepreciation);
  let tax = new Decimal(a.openingTaxAccumulatedDepreciation);
  for (const [period, v] of faPosted(c, a.id)) {
    if (upTo && monthEnd(period) > upTo) continue;
    acc = acc.plus(v.amount);
    tax = tax.plus(v.taxAmount);
  }
  return { acc, tax };
}

function faSummary(c: MockCompany, a: FaAsset): AssetSummary {
  const cat = faCategoryOf(c, a);
  const { acc } = faAccumulated(c, a);
  return {
    id: a.id,
    code: a.code,
    name: a.name,
    category: { id: cat.id, code: cat.code, name: cat.name },
    status: a.status,
    inServiceDate: a.inServiceDate,
    cost: a.cost,
    accumulatedDepreciation: acc.toFixed(2),
    netBookValue: new Decimal(a.cost).minus(acc).toFixed(2),
    location: a.location,
    responsiblePerson: a.responsiblePerson,
  };
}

function hydrateFaAsset(c: MockCompany, a: FaAsset): Asset {
  const { tax } = faAccumulated(c, a);
  return {
    ...faSummary(c, a),
    acquisitionDate: a.acquisitionDate,
    salvageValue: a.salvageValue,
    method: a.method,
    decliningFactor: a.decliningFactor,
    usefulLifeMonths: a.usefulLifeMonths,
    taxUsefulLifeMonths: a.taxUsefulLifeMonths,
    openingAccumulatedDepreciation: a.openingAccumulatedDepreciation,
    openingTaxAccumulatedDepreciation: a.openingTaxAccumulatedDepreciation,
    openingPeriod: a.openingPeriod,
    taxAccumulatedDepreciation: tax.toFixed(2),
    description: a.description,
    acquisitionEntryId: a.acquisitionEntryId,
    activatedAt: a.activatedAt,
    disposal: a.disposal
      ? {
          date: a.disposal.date,
          type: a.disposal.type,
          proceeds: a.disposal.proceeds,
          proceedsAccount: settingsAccountOf(c, a.disposal.proceedsAccountId),
          gainLoss: a.disposal.gainLoss,
          reason: a.disposal.reason,
          entryId: a.disposal.entryId,
        }
      : null,
  };
}

const FA_ACTIVE_EDITABLE = ['name', 'location', 'responsiblePerson', 'description'] as const;

function saveFaAssetIn(c: MockCompany, id: string | null, input: AssetInput): FaAsset {
  const data = parse(AssetInput, input);
  const st = faState(c);
  if (!st.categories.some((x) => x.id === data.categoryId)) fail(400, 'Ангилал олдсонгүй');
  const code = data.code.trim();
  if (st.assets.some((x) => x.id !== id && x.code === code)) fail(409, `"${code}" дугаартай хөрөнгө аль хэдийн байна`);
  const fields = {
    code,
    name: data.name.trim(),
    categoryId: data.categoryId,
    acquisitionDate: data.acquisitionDate,
    inServiceDate: data.inServiceDate,
    cost: new Decimal(data.cost).toFixed(2),
    salvageValue: new Decimal(data.salvageValue).toFixed(2),
    method: data.method,
    decliningFactor: data.decliningFactor,
    usefulLifeMonths: data.usefulLifeMonths,
    taxUsefulLifeMonths: data.taxUsefulLifeMonths,
    openingAccumulatedDepreciation: new Decimal(data.openingAccumulatedDepreciation).toFixed(2),
    openingTaxAccumulatedDepreciation: new Decimal(data.openingTaxAccumulatedDepreciation).toFixed(2),
    openingPeriod: data.openingPeriod,
    location: data.location || null,
    responsiblePerson: data.responsiblePerson || null,
    description: data.description || null,
  };
  if (!id) {
    const a: FaAsset = { id: uid(), ...fields, status: 'draft', acquisitionEntryId: null, activatedAt: null, disposal: null };
    st.assets.push(a);
    return a;
  }
  const a = findFaAsset(c, id);
  if (a.status === 'disposed') fail(409, 'Данснаас хассан хөрөнгийг засах боломжгүй');
  if (a.status === 'active') {
    const editable: readonly string[] = FA_ACTIVE_EDITABLE;
    for (const k of Object.keys(fields) as (keyof typeof fields)[]) {
      if (!editable.includes(k) && fields[k] !== a[k]) fail(409, 'Ашиглалтад орсон хөрөнгийн нэр, байршил, хариуцагч, тайлбараас бусдыг өөрчлөх боломжгүй');
    }
  }
  Object.assign(a, fields);
  return a;
}

const faJournal = (
  c: MockCompany,
  assetId: string,
  date: string,
  description: string,
  lines: JournalEntryInput['lines'],
  at: string,
): StoredEntry => {
  const e = createEntry(c, { date, description: description.slice(0, 500), lines }, at);
  e.source = 'fixed_assets';
  e.sourceDocumentId = assetId;
  postEntry(c, e.id, at);
  return e;
};

function activateFaAssetIn(c: MockCompany, id: string, input: ActivateAssetInput, at = nowIso()): FaAsset {
  const data = parse(ActivateAssetInput, input);
  const a = findFaAsset(c, id);
  if (a.status !== 'draft') fail(409, 'Зөвхөн ноорог хөрөнгийг ашиглалтад оруулна');
  if (data.acquisitionPosting === 'journal') {
    const cat = faCategoryOf(c, a);
    assertOpenPeriod(c, a.acquisitionDate);
    const e = faJournal(
      c,
      a.id,
      a.acquisitionDate,
      `Үндсэн хөрөнгө олж авсан: ${a.code} ${a.name}`,
      [
        { accountId: cat.assetAccountId, debit: a.cost, credit: '0.00' },
        { accountId: data.counterAccountId!, debit: '0.00', credit: a.cost, partnerId: data.partnerId },
      ],
      at,
    );
    a.acquisitionEntryId = e.id;
  }
  a.status = 'active';
  a.activatedAt = at;
  return a;
}

function disposeFaAssetIn(c: MockCompany, id: string, input: DisposeAssetInput, at = nowIso()): FaAsset {
  const data = parse(DisposeAssetInput, input);
  const a = findFaAsset(c, id);
  if (a.status !== 'active') fail(409, 'Зөвхөн ашиглалтад байгаа хөрөнгийг данснаас хасна');
  if (data.date < a.inServiceDate) fail(400, 'Данснаас хасах огноо ашиглалтад орсон огнооноос өмнө байж болохгүй');
  assertOpenPeriod(c, data.date);
  const prev = addMonths(data.date.slice(0, 7), -1);
  const { acc } = faAccumulated(c, a);
  if (plannedAccumulated(a, prev).gt(acc)) fail(409, `${prev} сар хүртэл элэгдэл бодогдоогүй байна. Эхлээд сарын элэгдлээ бодно уу.`);
  const settings = faState(c).settings!;
  const cat = faCategoryOf(c, a);
  const proceeds = data.type === 'sale' ? new Decimal(data.proceeds) : new Decimal(0);
  const nbv = new Decimal(a.cost).minus(acc);
  const gl = proceeds.minus(nbv);
  const lines: JournalEntryInput['lines'] = [];
  if (acc.gt(0)) lines.push({ accountId: cat.accumulatedAccountId, debit: acc.toFixed(2), credit: '0.00' });
  if (proceeds.gt(0)) lines.push({ accountId: data.proceedsAccountId!, debit: proceeds.toFixed(2), credit: '0.00', partnerId: data.partnerId });
  lines.push({ accountId: cat.assetAccountId, debit: '0.00', credit: a.cost });
  if (gl.gt(0)) lines.push({ accountId: settings.gainAccountId ?? fail(400, 'Олзын данс тохируулаагүй байна'), debit: '0.00', credit: gl.toFixed(2) });
  if (gl.lt(0)) lines.push({ accountId: settings.lossAccountId ?? fail(400, 'Гарзын данс тохируулаагүй байна'), debit: gl.abs().toFixed(2), credit: '0.00' });
  const reason = data.reason.trim();
  const e = faJournal(c, a.id, data.date, `Үндсэн хөрөнгө данснаас хасав: ${a.code} ${a.name}${reason ? ` — ${reason}` : ''}`, lines, at);
  a.status = 'disposed';
  a.disposal = {
    date: data.date,
    type: data.type,
    proceeds: proceeds.toFixed(2),
    proceedsAccountId: data.type === 'sale' ? data.proceedsAccountId : null,
    gainLoss: gl.toFixed(2),
    reason,
    entryId: e.id,
  };
  return a;
}

function cancelFaDisposalIn(c: MockCompany, id: string, input: CancelDisposalInput, at = nowIso()): FaAsset {
  const data = parse(CancelDisposalInput, input);
  const a = findFaAsset(c, id);
  if (a.status !== 'disposed' || !a.disposal) fail(409, 'Хөрөнгө данснаас хасагдаагүй байна');
  const period = a.disposal.date.slice(0, 7);
  if (faState(c).runs.some((r) => r.status === 'posted' && periodOf(r.year, r.month) > period)) {
    fail(409, 'Данснаас хассан сараас хойш элэгдлийн тооцоо хийгдсэн тул цуцлах боломжгүй');
  }
  reverseEntry(c, a.disposal.entryId, { date: data.date, description: `Данснаас хасалтын цуцлалт: ${a.code}` }, at);
  a.status = 'active';
  a.disposal = null;
  return a;
}

function listFaAssetsIn(c: MockCompany, q: FixedAssetListQuery): Paginated<AssetSummary> {
  const search = q.search?.trim().toLowerCase();
  const rows = faState(c)
    .assets.filter((a) => {
      if (q.categoryId && a.categoryId !== q.categoryId) return false;
      if (q.status && a.status !== q.status) return false;
      return !search || [a.code, a.name, a.location ?? '', a.responsiblePerson ?? ''].some((s) => s.toLowerCase().includes(search));
    })
    .sort((a, b) => a.code.localeCompare(b.code));
  const page = paginate(rows, q.page, q.pageSize);
  return { ...page, items: page.items.map((a) => faSummary(c, a)) };
}

function faSchedule(c: MockCompany, id: string): AssetSchedule {
  const a = findFaAsset(c, id);
  const rows = buildSchedule(a, faPosted(c, a.id), a.disposal?.date.slice(0, 7));
  return { assetId: a.id, startPeriod: startPeriodOf(a.inServiceDate, a.openingPeriod), rows };
}

/* --- Элэгдлийн run --- */

function faRunLines(c: MockCompany, period: string): DepreciationRunLine[] {
  const st = faState(c);
  const out: DepreciationRunLine[] = [];
  for (const a of [...st.assets].sort((x, y) => x.code.localeCompare(y.code))) {
    const live = a.status === 'active' || (a.status === 'disposed' && !!a.disposal && a.disposal.date.slice(0, 7) > period);
    if (!live) continue;
    const { acc, tax } = faAccumulated(c, a);
    const m = monthAmounts(a, period, acc, tax);
    if (m.amount.isZero() && m.taxAmount.isZero()) continue;
    out.push({
      assetId: a.id,
      assetCode: a.code,
      assetName: a.name,
      categoryName: faCategoryOf(c, a).name,
      amount: m.amount.toFixed(2),
      taxAmount: m.taxAmount.toFixed(2),
      accumulatedAfter: acc.plus(m.amount).toFixed(2),
      netBookValueAfter: new Decimal(a.cost).minus(acc).minus(m.amount).toFixed(2),
    });
  }
  return out;
}

const sumField = (lines: DepreciationRunLine[], k: 'amount' | 'taxAmount'): string => lines.reduce((s, l) => s.plus(l[k]), new Decimal(0)).toFixed(2);

function faRunBlockedReason(c: MockCompany, year: number, month: number): string | null {
  const period = periodOf(year, month);
  const posted = faState(c).runs.filter((r) => r.status === 'posted');
  if (posted.length > 0) {
    const last = posted.map((r) => periodOf(r.year, r.month)).sort().pop()!;
    const next = addMonths(last, 1);
    if (period !== next) return `Дараагийн бодох сар ${next} байна (сүүлийн бодогдсон сар: ${last})`;
  }
  const p = periodFor(c, lastDayOf(year, month));
  if (!p) return `${period} сарын тайлант үе бүртгэгдээгүй байна`;
  if (p.status === 'closed') return `${period} сарын тайлант үе хаагдсан байна`;
  return null;
}

function previewFaRunIn(c: MockCompany, input: DepreciationRunInput): DepreciationRunPreview {
  const data = parse(DepreciationRunInput, input);
  const lines = faRunLines(c, periodOf(data.year, data.month));
  return {
    year: data.year,
    month: data.month,
    totalAmount: sumField(lines, 'amount'),
    totalTaxAmount: sumField(lines, 'taxAmount'),
    lines,
    blockedReason: faRunBlockedReason(c, data.year, data.month),
  };
}

function createFaRunIn(c: MockCompany, input: DepreciationRunInput, at = nowIso()): FaRun {
  const data = parse(DepreciationRunInput, input);
  const blocked = faRunBlockedReason(c, data.year, data.month);
  if (blocked) fail(409, blocked);
  const st = faState(c);
  const lines = faRunLines(c, periodOf(data.year, data.month));
  const groups = new Map<string, Decimal>();
  for (const l of lines) {
    const cat = faCategoryOf(c, findFaAsset(c, l.assetId));
    const k = `${cat.expenseAccountId}|${cat.accumulatedAccountId}`;
    groups.set(k, (groups.get(k) ?? new Decimal(0)).plus(l.amount));
  }
  const entryLines: JournalEntryInput['lines'] = [];
  for (const [k, amt] of groups) {
    if (amt.isZero()) continue;
    const [exp, accum] = k.split('|');
    entryLines.push({ accountId: exp, debit: amt.toFixed(2), credit: '0.00' }, { accountId: accum, debit: '0.00', credit: amt.toFixed(2) });
  }
  let entryId: string | null = null;
  if (entryLines.length > 0) {
    const e = createEntry(c, { date: lastDayOf(data.year, data.month), description: `Элэгдэл: ${periodOf(data.year, data.month)}`, lines: entryLines }, at);
    e.source = 'fixed_assets';
    postEntry(c, e.id, at);
    entryId = e.id;
  }
  const run: FaRun = {
    id: uid(),
    year: data.year,
    month: data.month,
    status: 'posted',
    totalAmount: sumField(lines, 'amount'),
    totalTaxAmount: sumField(lines, 'taxAmount'),
    assetCount: lines.length,
    journalEntryId: entryId,
    reversalEntryId: null,
    postedAt: at,
    cancelledAt: null,
    lines,
  };
  st.runs.push(run);
  return run;
}

function cancelFaRunIn(c: MockCompany, id: string, at = nowIso()): FaRun {
  const st = faState(c);
  const run = st.runs.find((r) => r.id === id);
  if (!run) fail(404, 'Элэгдлийн тооцоо олдсонгүй');
  if (run.status !== 'posted') fail(409, 'Энэ тооцоо аль хэдийн цуцлагдсан байна');
  const period = periodOf(run.year, run.month);
  const latest = st.runs.filter((r) => r.status === 'posted').map((r) => periodOf(r.year, r.month)).sort().pop();
  if (latest !== period) fail(409, 'Зөвхөн хамгийн сүүлийн бодогдсон тооцоог цуцлах боломжтой');
  if (st.assets.some((a) => a.status === 'disposed' && a.disposal && a.disposal.date >= `${period}-01`)) {
    fail(409, 'Энэ сараас хойш данснаас хассан хөрөнгө байгаа тул цуцлах боломжгүй');
  }
  if (run.journalEntryId) {
    const rev = reverseEntry(c, run.journalEntryId, { date: lastDayOf(run.year, run.month), description: `Элэгдлийн цуцлалт: ${period}` }, at);
    run.reversalEntryId = rev.id;
  }
  run.status = 'cancelled';
  run.cancelledAt = at;
  return run;
}

const faRunSummary = ({ lines: _lines, ...run }: FaRun): DepreciationRun => run;

/* --- Тайлан --- */

function faRegisterIn(c: MockCompany, q: AssetRegisterQuery): AssetRegisterReport {
  const rows: AssetRegisterReport['rows'] = [];
  const tot = { cost: new Decimal(0), acc: new Decimal(0), nbv: new Decimal(0), tax: new Decimal(0), taxNbv: new Decimal(0) };
  for (const a of [...faState(c).assets].sort((x, y) => x.code.localeCompare(y.code))) {
    if (a.status === 'draft' || a.acquisitionDate > q.date) continue;
    if (q.categoryId && a.categoryId !== q.categoryId) continue;
    const status: AssetStatus = a.disposal && a.disposal.date <= q.date ? 'disposed' : 'active';
    // Хугацаанд данснаас хасагдсан хөрөнгө бүртгэлд байхгүй (зөвхөн "Данснаас хассан" шүүлтүүрээр харагдана)
    if (q.status ? status !== q.status : status === 'disposed') continue;
    const { acc, tax } = faAccumulated(c, a, q.date);
    const cost = new Decimal(a.cost);
    rows.push({
      assetId: a.id,
      code: a.code,
      name: a.name,
      categoryName: faCategoryOf(c, a).name,
      status,
      inServiceDate: a.inServiceDate,
      cost: cost.toFixed(2),
      accumulatedDepreciation: acc.toFixed(2),
      netBookValue: cost.minus(acc).toFixed(2),
      taxAccumulatedDepreciation: tax.toFixed(2),
      taxNetBookValue: cost.minus(tax).toFixed(2),
    });
    tot.cost = tot.cost.plus(cost);
    tot.acc = tot.acc.plus(acc);
    tot.nbv = tot.nbv.plus(cost.minus(acc));
    tot.tax = tot.tax.plus(tax);
    tot.taxNbv = tot.taxNbv.plus(cost.minus(tax));
  }
  return {
    date: q.date,
    rows,
    totals: {
      cost: tot.cost.toFixed(2),
      accumulatedDepreciation: tot.acc.toFixed(2),
      netBookValue: tot.nbv.toFixed(2),
      taxAccumulatedDepreciation: tot.tax.toFixed(2),
      taxNetBookValue: tot.taxNbv.toFixed(2),
    },
  };
}

function faDepreciationReportIn(c: MockCompany, q: DepreciationReportQuery): DepreciationReport {
  if (q.from > q.to) fail(400, 'Эхлэх сар дуусах сараас хойш байж болохгүй');
  const st = faState(c);
  const byAsset = new Map<string, { amount: Decimal; tax: Decimal }>();
  for (const r of st.runs) {
    const p = periodOf(r.year, r.month);
    if (r.status !== 'posted' || p < q.from || p > q.to) continue;
    for (const l of r.lines) {
      const cur = byAsset.get(l.assetId) ?? { amount: new Decimal(0), tax: new Decimal(0) };
      byAsset.set(l.assetId, { amount: cur.amount.plus(l.amount), tax: cur.tax.plus(l.taxAmount) });
    }
  }
  const rows: DepreciationReport['rows'] = [];
  for (const a of [...st.assets].sort((x, y) => x.code.localeCompare(y.code))) {
    const v = byAsset.get(a.id);
    if (!v || (q.categoryId && a.categoryId !== q.categoryId)) continue;
    rows.push({
      assetId: a.id,
      code: a.code,
      name: a.name,
      categoryName: faCategoryOf(c, a).name,
      amount: v.amount.toFixed(2),
      taxAmount: v.tax.toFixed(2),
      difference: v.amount.minus(v.tax).toFixed(2),
    });
  }
  const sum = (k: 'amount' | 'taxAmount' | 'difference') => rows.reduce((s, r) => s.plus(r[k]), new Decimal(0)).toFixed(2);
  return { from: q.from, to: q.to, rows, totals: { amount: sum('amount'), taxAmount: sum('taxAmount'), difference: sum('difference') } };
}

/* ---------------- Цалин (payroll) ---------------- */

const PR_DEFAULT_ACCOUNTS: Record<keyof Omit<StoredPayrollSettings, 'accidentRate'>, string[]> = {
  salaryExpenseAccountId: ['7301', '7101'],
  employerNdshExpenseAccountId: ['7302', '7102'],
  salaryPayableAccountId: ['3201', '3102'],
  ndshPayableAccountId: ['3202', '3113'],
  pitPayableAccountId: ['3303', '3112'],
  deductionAccountId: ['1701', '1202'],
  advanceAccountId: ['3201', '3102'],
};

function prState(c: MockCompany): PayrollState {
  c.payroll ??= { settings: null, employees: [], runs: [], orgUnits: [] };
  const st = c.payroll;
  if (!st.settings) {
    const byCode = new Map(c.accounts.filter((a) => !a.isGroup).map((a) => [a.code, a.id]));
    const pick = (codes: string[]): string | null => codes.map((k) => byCode.get(k)).find(Boolean) ?? null;
    const s: StoredPayrollSettings = {
      salaryExpenseAccountId: pick(PR_DEFAULT_ACCOUNTS.salaryExpenseAccountId),
      employerNdshExpenseAccountId: pick(PR_DEFAULT_ACCOUNTS.employerNdshExpenseAccountId),
      salaryPayableAccountId: pick(PR_DEFAULT_ACCOUNTS.salaryPayableAccountId),
      ndshPayableAccountId: pick(PR_DEFAULT_ACCOUNTS.ndshPayableAccountId),
      pitPayableAccountId: pick(PR_DEFAULT_ACCOUNTS.pitPayableAccountId),
      deductionAccountId: pick(PR_DEFAULT_ACCOUNTS.deductionAccountId),
      advanceAccountId: pick(PR_DEFAULT_ACCOUNTS.advanceAccountId),
      accidentRate: '0.5',
    };
    st.settings = s;
  }
  return st;
}

function hydratePrSettings(c: MockCompany): PayrollSettings {
  const s = prState(c).settings!;
  return {
    salaryExpenseAccount: settingsAccountOf(c, s.salaryExpenseAccountId),
    employerNdshExpenseAccount: settingsAccountOf(c, s.employerNdshExpenseAccountId),
    salaryPayableAccount: settingsAccountOf(c, s.salaryPayableAccountId),
    ndshPayableAccount: settingsAccountOf(c, s.ndshPayableAccountId),
    pitPayableAccount: settingsAccountOf(c, s.pitPayableAccountId),
    deductionAccount: settingsAccountOf(c, s.deductionAccountId),
    advanceAccount: settingsAccountOf(c, s.advanceAccountId),
    accidentRate: s.accidentRate,
  };
}

function savePrSettingsIn(c: MockCompany, input: PayrollSettingsInput): PayrollSettings {
  const d = parse(PayrollSettingsInput, input);
  const st = prState(c);
  st.settings = {
    salaryExpenseAccountId: faAccount(c, d.salaryExpenseAccountId, 'Цалингийн зардлын данс'),
    employerNdshExpenseAccountId: faAccount(c, d.employerNdshExpenseAccountId, 'Ажил олгогчийн НДШ-ийн зардлын данс'),
    salaryPayableAccountId: faAccount(c, d.salaryPayableAccountId, 'Цалингийн өглөгийн данс'),
    ndshPayableAccountId: faAccount(c, d.ndshPayableAccountId, 'НДШ-ийн өглөгийн данс'),
    pitPayableAccountId: faAccount(c, d.pitPayableAccountId, 'ХХОАТ-ын өглөгийн данс'),
    deductionAccountId: faAccount(c, d.deductionAccountId, 'Суутгалын данс'),
    advanceAccountId: d.advanceAccountId ? faAccount(c, d.advanceAccountId, 'Урьдчилгааны данс') : st.settings?.advanceAccountId ?? null,
    accidentRate: d.accidentRate,
  };
  return hydratePrSettings(c);
}

const prToday = (): string => new Date().toISOString().slice(0, 10);

function hydratePrEmployee(c: MockCompany, e: PrEmp): Employee {
  const { branchId, departmentId, ...rest } = e;
  const units = prState(c).orgUnits;
  const ref = (id: string | null) => {
    const u = id ? units.find((x) => x.id === id) : undefined;
    return u ? { id: u.id, name: u.name } : null;
  };
  return { ...rest, branch: ref(branchId), department: ref(departmentId), insuredTypeName: insuredTypesFor(prToday()).find((t) => t.code === e.insuredTypeCode)?.name ?? null };
}

function listPrEmployeesIn(c: MockCompany, q: PrEmployeeQuery): Paginated<Employee> {
  const s = q.search?.trim().toLowerCase();
  const items = prState(c)
    .employees.filter((e) => (q.isActive ? e.isActive === (q.isActive === 'true') : true))
    .map((e) => hydratePrEmployee(c, e))
    .filter((e) => !s || `${e.code} ${e.lastName} ${e.firstName} ${e.registrationNumber} ${e.position ?? ''} ${e.department?.name ?? ''} ${e.branch?.name ?? ''}`.toLowerCase().includes(s))
    .sort((a, b) => a.code.localeCompare(b.code));
  return paginate(items, q.page, q.pageSize);
}

function findPrEmp(c: MockCompany, id: string): PrEmp {
  const e = prState(c).employees.find((x) => x.id === id);
  if (!e) fail(404, 'Ажилтан олдсонгүй');
  return e;
}

function savePrEmployeeIn(c: MockCompany, id: string | null, input: EmployeeInput): Employee {
  const d = parse(EmployeeInput, input);
  const st = prState(c);
  if (st.employees.some((e) => e.id !== id && e.code === d.code)) fail(409, `"${d.code}" кодтой ажилтан аль хэдийн байна`);
  if (st.employees.some((e) => e.id !== id && e.registrationNumber === d.registrationNumber)) fail(409, `${d.registrationNumber} регистрийн дугаартай ажилтан аль хэдийн байна`);
  if (!insuredTypesFor(prToday()).some((t) => t.code === d.insuredTypeCode)) fail(400, `"${d.insuredTypeCode}" даатгуулагчийн төрлийн код олдсонгүй`);
  if (d.branchId && !st.orgUnits.some((u) => u.id === d.branchId && u.kind === 'branch')) fail(400, 'Салбар олдсонгүй');
  if (d.departmentId && !st.orgUnits.some((u) => u.id === d.departmentId && u.kind === 'department')) fail(400, 'Хэлтэс олдсонгүй');
  const fields = { ...d, baseSalary: new Decimal(d.baseSalary).toFixed(2) };
  if (!id) {
    const e: PrEmp = { id: uid(), ...fields };
    st.employees.push(e);
    return hydratePrEmployee(c, e);
  }
  const e = findPrEmp(c, id);
  Object.assign(e, fields);
  return hydratePrEmployee(c, e);
}

function listPrOrgUnitsIn(c: MockCompany, kind?: OrgUnitKind, includeInactive?: boolean): OrgUnit[] {
  return prState(c)
    .orgUnits.filter((u) => (!kind || u.kind === kind) && (includeInactive || u.isActive))
    .sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name))
    .map((u) => ({ ...u }));
}

function savePrOrgUnitIn(c: MockCompany, id: string | null, input: OrgUnitInput): OrgUnit {
  const d = parse(OrgUnitInput, input);
  const st = prState(c);
  if (st.orgUnits.some((u) => u.id !== id && u.kind === d.kind && u.name.toLowerCase() === d.name.toLowerCase())) fail(409, `"${d.name}" нэртэй бүртгэл аль хэдийн байна`);
  if (!id) {
    const u: OrgUnit = { id: uid(), kind: d.kind, name: d.name, isActive: d.isActive };
    st.orgUnits.push(u);
    return { ...u };
  }
  const u = st.orgUnits.find((x) => x.id === id);
  if (!u) fail(404, 'Бүртгэл олдсонгүй');
  u.name = d.name;
  u.isActive = d.isActive;
  return { ...u };
}

const prRunDate = (r: { year: number; month: number }): string => lastDayOf(r.year, r.month);
const prNameOf = (e: PrEmp): string => `${e.lastName} ${e.firstName}`;

function prTotals(lines: PayrollLine[]): PayrollTotals {
  const sum = (k: keyof PayrollTotals): string => lines.reduce((s, l) => s.plus(l[k]), new Decimal(0)).toFixed(2);
  return { gross: sum('gross'), employeeNdsh: sum('employeeNdsh'), employerNdsh: sum('employerNdsh'), pit: sum('pit'), advance: sum('advance'), otherDeductions: sum('otherDeductions'), net: sum('net') };
}

const prSummary = (r: PrRun): PayrollRunSummary => ({
  id: r.id,
  year: r.year,
  month: r.month,
  status: r.status,
  scheduledDays: r.scheduledDays,
  employeeCount: r.lines.length,
  totals: prTotals(r.lines),
  journalEntryId: r.journalEntryId,
  reversalEntryId: r.reversalEntryId,
  postedAt: r.postedAt,
});

const prFull = (r: PrRun): PayrollRun => ({ ...prSummary(r), parameters: r.parameters, insuredTypes: r.insuredTypes, lines: r.lines });

type PrInputs = Pick<PayrollLine, 'overtime' | 'bonus' | 'otherAdditions' | 'otherDeductions' | 'note' | 'workedDays' | 'vacationDays'>;

const PR_ZERO = { vacationDays: '0', overtime: '0.00', bonus: '0.00', otherAdditions: '0.00', otherDeductions: '0.00', note: null };

/** Ажилтны ээлжийн амралтын дундаж өдрийн цалин: өмнөх батлагдсан ≤12 сарын Σ(gross − vacationPay) / Σ workedDays */
function prAverageWageIn(c: MockCompany, employeeId: string, year: number, month: number): AverageWage {
  const e = findPrEmp(c, employeeId);
  const key = year * 12 + month;
  const months = prState(c)
    .runs.filter((r) => r.status === 'posted' && r.year * 12 + r.month < key)
    .sort((a, b) => b.year * 12 + b.month - (a.year * 12 + a.month))
    .flatMap((r) => {
      const l = r.lines.find((x) => x.employeeId === employeeId);
      return l ? [{ year: r.year, month: r.month, wage: new Decimal(l.gross).minus(l.vacationPay).toFixed(2), workedDays: l.workedDays }] : [];
    })
    .slice(0, VACATION_AVERAGE_MONTHS);
  const totalWage = months.reduce((s, m) => s.plus(m.wage), new Decimal(0));
  const totalDays = months.reduce((s, m) => s.plus(m.workedDays), new Decimal(0));
  const base = { employeeId, year, month, months, totalWage: totalWage.toFixed(2), totalDays: totalDays.toString() };
  if (totalDays.gt(0)) return { ...base, dailyAverage: totalWage.div(totalDays).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2), isFallback: false };
  const run = prState(c).runs.find((r) => r.year === year && r.month === month && r.status !== 'cancelled');
  const scheduled = run?.scheduledDays ?? weekdaysInMonth(year, month);
  return { ...base, dailyAverage: new Decimal(e.baseSalary).div(scheduled).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2), isFallback: true };
}

/** Тухайн ажилтны, тухайн сарын posted олголтын нийлбэр */
function prAdvanceOf(c: MockCompany, employeeId: string, year: number, month: number): Decimal {
  return (prState(c).advances ?? [])
    .filter((a) => a.status === 'posted' && a.year === year && a.month === month)
    .flatMap((a) => a.lines)
    .filter((l) => l.employeeId === employeeId)
    .reduce((s, l) => s.plus(l.amount), new Decimal(0));
}

function prBuildLine(c: MockCompany, run: PrRun, e: PrEmp, inp: PrInputs, id: string): PayrollLine {
  const type = run.insuredTypes.find((t) => t.code === e.insuredTypeCode);
  if (!type) fail(400, `${prNameOf(e)}: "${e.insuredTypeCode}" даатгуулагчийн төрлийн код олдсонгүй`);
  const vacationDays = new Decimal(inp.vacationDays);
  const daysSum = new Decimal(inp.workedDays).plus(vacationDays);
  if (daysSum.gt(run.scheduledDays)) fail(400, `${prNameOf(e)}: ажилласан + амралтын өдөр (${daysSum}) ажлын өдрөөс (${run.scheduledDays}) хэтэрсэн байна`);
  const advance = prAdvanceOf(c, e.id, run.year, run.month);
  const averageDailyWage = vacationDays.isZero() ? new Decimal(0) : new Decimal(prAverageWageIn(c, e.id, run.year, run.month).dailyAverage);
  const vacationPay = averageDailyWage.times(vacationDays).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const calc = calcLine(run.parameters, type, e.accidentRate ?? run.defaultAccidentRate, {
    vacationPay,
    baseSalary: e.baseSalary,
    workedDays: inp.workedDays,
    scheduledDays: run.scheduledDays,
    overtime: inp.overtime,
    bonus: inp.bonus,
    otherAdditions: inp.otherAdditions,
    advance,
    otherDeductions: inp.otherDeductions,
    ndshInsured: e.ndshInsured,
    pitCreditEligible: e.pitCreditEligible,
  });
  if (new Decimal(calc.net).isNeg()) fail(400, `${prNameOf(e)}: гарт олгох дүн сөрөг байна — суутгалыг багасгана уу`);
  return {
    id,
    employeeId: e.id,
    employeeCode: e.code,
    employeeName: prNameOf(e),
    registrationNumber: e.registrationNumber,
    position: e.position,
    baseSalary: e.baseSalary,
    workedDays: inp.workedDays,
    vacationDays: vacationDays.toString(),
    averageDailyWage: averageDailyWage.toFixed(2),
    vacationPay: vacationPay.toFixed(2),
    overtime: inp.overtime,
    bonus: inp.bonus,
    otherAdditions: inp.otherAdditions,
    advance: advance.toFixed(2),
    otherDeductions: inp.otherDeductions,
    note: inp.note,
    ...calc,
  };
}

const prAccidentRate = (c: MockCompany): string => prState(c).settings!.accidentRate;

const prEligible = (e: PrEmp, year: number, month: number): boolean =>
  e.isActive && e.hireDate <= lastDayOf(year, month) && (!e.terminationDate || e.terminationDate >= `${periodOf(year, month)}-01`);

function prDefaultInputs(run: PrRun, e: PrEmp): PrInputs {
  return { workedDays: String(defaultWorkedDays(run.year, run.month, run.scheduledDays, e.hireDate, e.terminationDate)), ...PR_ZERO };
}

function createPrRunIn(c: MockCompany, input: CreatePayrollRunInput): PrRun {
  const d = parse(CreatePayrollRunInput, input);
  const st = prState(c);
  if (st.runs.some((r) => r.year === d.year && r.month === d.month && r.status !== 'cancelled')) fail(409, `${d.year} оны ${d.month}-р сард цалингийн тооцоо аль хэдийн байна`);
  const parameters = parametersFor(lastDayOf(d.year, d.month));
  const run: PrRun = {
    id: uid(),
    year: d.year,
    month: d.month,
    status: 'draft',
    scheduledDays: d.scheduledDays ?? weekdaysInMonth(d.year, d.month),
    journalEntryId: null,
    reversalEntryId: null,
    postedAt: null,
    parameters,
    insuredTypes: insuredTypesFor(lastDayOf(d.year, d.month)),
    defaultAccidentRate: prAccidentRate(c),
    lines: [],
  };
  run.lines = st.employees
    .filter((e) => prEligible(e, d.year, d.month))
    .sort((a, b) => a.code.localeCompare(b.code))
    .map((e) => prBuildLine(c, run, e, prDefaultInputs(run, e), uid()));
  st.runs.push(run);
  return run;
}

function findPrRun(c: MockCompany, id: string): PrRun {
  const r = prState(c).runs.find((x) => x.id === id);
  if (!r) fail(404, 'Цалингийн тооцоо олдсонгүй');
  return r;
}

function prDraft(c: MockCompany, id: string): PrRun {
  const r = findPrRun(c, id);
  if (r.status !== 'draft') fail(409, 'Зөвхөн ноорог тооцоог өөрчлөх боломжтой');
  return r;
}

function updatePrLineIn(c: MockCompany, runId: string, lineId: string, input: PayrollLineInput): PrRun {
  const d = parse(PayrollLineInput, input);
  const run = prDraft(c, runId);
  const idx = run.lines.findIndex((l) => l.id === lineId);
  if (idx < 0) fail(404, 'Мөр олдсонгүй');
  const old = run.lines[idx];
  run.lines[idx] = prBuildLine(c, run, findPrEmp(c, old.employeeId), d, old.id);
  return run;
}

function refreshPrRunIn(c: MockCompany, runId: string): PrRun {
  const run = prDraft(c, runId);
  run.parameters = parametersFor(prRunDate(run));
  run.insuredTypes = insuredTypesFor(prRunDate(run));
  run.defaultAccidentRate = prAccidentRate(c);
  const old = new Map(run.lines.map((l) => [l.employeeId, l]));
  run.lines = prState(c)
    .employees.filter((e) => prEligible(e, run.year, run.month))
    .sort((a, b) => a.code.localeCompare(b.code))
    .map((e) => {
      const o = old.get(e.id);
      return prBuildLine(c, run, e, o ?? prDefaultInputs(run, e), o?.id ?? uid());
    });
  return run;
}

/* ---- Цалингийн урьдчилгаа (Iteration 21) ---- */

const prAdvanceTotal = (a: PrAdvance): Decimal => a.lines.reduce((s, l) => s.plus(l.amount), new Decimal(0));

function findPrAdvance(c: MockCompany, id: string): PrAdvance {
  const a = (prState(c).advances ?? []).find((x) => x.id === id);
  if (!a) fail(404, 'Урьдчилгаа олдсонгүй');
  return a;
}

function prAdvanceSummary(c: MockCompany, a: PrAdvance): PayrollAdvanceSummary {
  const acc = findCashAccount(c, a.cashBankAccountId);
  return {
    id: a.id,
    date: a.date,
    year: a.year,
    month: a.month,
    status: a.status,
    cashBankAccount: { id: acc.id, name: acc.name, kind: acc.kind },
    description: a.description,
    employeeCount: a.lines.length,
    total: prAdvanceTotal(a).toFixed(2),
    journalEntryId: a.journalEntryId,
    reversalEntryId: a.reversalEntryId,
    createdAt: a.createdAt,
  };
}

function prAdvanceFull(c: MockCompany, a: PrAdvance): PayrollAdvance {
  return {
    ...prAdvanceSummary(c, a),
    lines: a.lines.map((l) => {
      const e = findPrEmp(c, l.employeeId);
      return { id: l.id, employeeId: e.id, employeeCode: e.code, employeeName: prNameOf(e), amount: l.amount };
    }),
  };
}

function listPrAdvancesIn(c: MockCompany, q?: PayrollAdvancesQuery): PayrollAdvanceSummary[] {
  const f = q ? parse(PayrollAdvancesQuery, q) : {};
  return (prState(c).advances ?? [])
    .filter((a) => (!f.year || a.year === f.year) && (!f.month || a.month === f.month) && (!f.employeeId || a.lines.some((l) => l.employeeId === f.employeeId)))
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
    .slice(0, 500)
    .map((a) => prAdvanceSummary(c, a));
}

/** Тухайн сарын draft run-ийн мөрүүдийг олголтоос дахин тооцно; net сөрөг бол 400 (юу ч өөрчлөгдөхгүй) */
function prRecalcDraft(c: MockCompany, year: number, month: number): void {
  const run = prState(c).runs.find((r) => r.year === year && r.month === month && r.status === 'draft');
  if (!run) return;
  const next = run.lines.map((l) => prBuildLine(c, run, findPrEmp(c, l.employeeId), l, l.id));
  run.lines = next;
}

function prPostedRunBlocks(c: MockCompany, year: number, month: number): void {
  if (prState(c).runs.some((r) => r.year === year && r.month === month && r.status === 'posted')) fail(409, `${year} оны ${month}-р сарын цалингийн тооцоо батлагдсан тул урьдчилгааг өөрчлөх боломжгүй`);
}

function createPrAdvanceIn(c: MockCompany, input: PayrollAdvanceInput): PrAdvance {
  const d = parse(PayrollAdvanceInput, input);
  const st = prState(c);
  if (d.date > lastDayOf(d.year, d.month)) fail(400, 'Олголтын огноо сонгосон сарын сүүлийн өдрөөс хэтэрч болохгүй');
  const acc = c.cashAccounts.find((x) => x.id === d.cashBankAccountId);
  if (!acc || !acc.isActive) fail(400, 'Касс / харилцах данс олдсонгүй эсвэл идэвхгүй байна');
  for (const l of d.lines) {
    const e = st.employees.find((x) => x.id === l.employeeId);
    if (!e) fail(400, 'Ажилтан олдсонгүй');
    if (!(e.hireDate <= lastDayOf(d.year, d.month) && (!e.terminationDate || e.terminationDate >= `${periodOf(d.year, d.month)}-01`))) fail(400, `${prNameOf(e)}: тухайн сард ажиллаагүй байна`);
  }
  const advanceAccountId = st.settings!.advanceAccountId;
  if (!advanceAccountId) fail(409, 'Цалингийн тохиргоонд урьдчилгааны дансыг сонгоно уу');
  prPostedRunBlocks(c, d.year, d.month);
  assertPrPeriodOpen(c, d.date);
  const total = d.lines.reduce((s, l) => s.plus(l.amount), new Decimal(0));
  assertSufficientFunds(c, acc, d.date, total.toFixed(2));
  const at = nowIso();
  const entry = createEntry(
    c,
    {
      date: d.date,
      description: d.description ?? `${d.year} оны ${d.month}-р сарын цалингийн урьдчилгаа`,
      lines: [
        ...d.lines.map((l) => {
          const e = findPrEmp(c, l.employeeId);
          return { accountId: advanceAccountId, debit: new Decimal(l.amount).toFixed(2), credit: '0.00', description: `${e.code} ${prNameOf(e)}` };
        }),
        { accountId: acc.accountId, debit: '0.00', credit: total.toFixed(2) },
      ],
    },
    at,
  );
  entry.source = 'payroll';
  postEntry(c, entry.id, at);
  const adv: PrAdvance = {
    id: uid(),
    date: d.date,
    year: d.year,
    month: d.month,
    status: 'posted',
    cashBankAccountId: acc.id,
    description: d.description,
    lines: d.lines.map((l) => ({ id: uid(), employeeId: l.employeeId, amount: new Decimal(l.amount).toFixed(2) })),
    journalEntryId: entry.id,
    reversalEntryId: null,
    createdAt: at,
  };
  (st.advances ??= []).push(adv);
  try {
    prRecalcDraft(c, d.year, d.month);
  } catch (err) {
    st.advances = st.advances.filter((x) => x.id !== adv.id);
    throw err;
  }
  return adv;
}

function cancelPrAdvanceIn(c: MockCompany, id: string, input: CancelPayrollAdvanceInput): PrAdvance {
  const d = parse(CancelPayrollAdvanceInput, input ?? {});
  const a = findPrAdvance(c, id);
  if (a.status !== 'posted') fail(409, 'Зөвхөн олгосон урьдчилгааг цуцлах боломжтой');
  prPostedRunBlocks(c, a.year, a.month);
  const date = d.date ?? a.date;
  assertPrPeriodOpen(c, date);
  const rev = reverseEntry(c, a.journalEntryId!, { date, description: `Урьдчилгааны цуцлалт: ${periodOf(a.year, a.month)}` });
  rev.source = 'payroll';
  a.reversalEntryId = rev.id;
  a.status = 'cancelled';
  prRecalcDraft(c, a.year, a.month);
  return a;
}

function assertPrPeriodOpen(c: MockCompany, date: string): void {
  const p = periodFor(c, date);
  if (p?.status === 'closed') fail(409, `${p.year} оны ${p.month}-р сарын тайлант үе хаагдсан байна`);
}

function postPrRunIn(c: MockCompany, runId: string, at = nowIso()): PrRun {
  const run = prDraft(c, runId);
  if (run.lines.length === 0) fail(409, 'Тооцоонд ажилтан байхгүй тул батлах боломжгүй');
  const s = prState(c).settings!;
  const ids = [s.salaryExpenseAccountId, s.employerNdshExpenseAccountId, s.salaryPayableAccountId, s.ndshPayableAccountId, s.pitPayableAccountId, s.deductionAccountId, s.advanceAccountId];
  if (ids.some((v) => !v)) fail(409, 'Цалингийн тохиргооны дансуудыг сонгоно уу');
  const date = prRunDate(run);
  assertPrPeriodOpen(c, date);
  const t = prTotals(run.lines);
  const ndshAll = new Decimal(t.employeeNdsh).plus(t.employerNdsh);
  const rows: [string, string, string][] = [
    [ids[0]!, t.gross, '0'],
    [ids[1]!, t.employerNdsh, '0'],
    [ids[2]!, '0', t.net],
    [ids[3]!, '0', ndshAll.toFixed(2)],
    [ids[4]!, '0', t.pit],
    [ids[5]!, '0', t.otherDeductions],
    [ids[6]!, '0', t.advance],
  ];
  const lines: JournalEntryInput['lines'] = rows
    .filter(([, dr, cr]) => !new Decimal(dr).isZero() || !new Decimal(cr).isZero())
    .map(([accountId, dr, cr]) => ({ accountId, debit: new Decimal(dr).toFixed(2), credit: new Decimal(cr).toFixed(2) }))
    .reduce<JournalEntryInput['lines']>((acc, l) => {
      const same = acc.find((x) => x.accountId === l.accountId && new Decimal(x.credit).gt(0) === new Decimal(l.credit).gt(0));
      if (same) {
        same.debit = new Decimal(same.debit).plus(l.debit).toFixed(2);
        same.credit = new Decimal(same.credit).plus(l.credit).toFixed(2);
      } else acc.push(l);
      return acc;
    }, []);
  const e = createEntry(c, { date, description: `Цалин: ${periodOf(run.year, run.month)}`, lines }, at);
  e.source = 'payroll';
  postEntry(c, e.id, at);
  run.journalEntryId = e.id;
  run.status = 'posted';
  run.postedAt = at;
  return run;
}

function cancelPrRunIn(c: MockCompany, runId: string, at = nowIso()): PrRun {
  const run = findPrRun(c, runId);
  if (run.status !== 'posted') fail(409, 'Зөвхөн батлагдсан тооцоог цуцлах боломжтой');
  const date = prRunDate(run);
  assertPrPeriodOpen(c, date);
  if (run.journalEntryId) {
    const rev = reverseEntry(c, run.journalEntryId, { date, description: `Цалингийн цуцлалт: ${periodOf(run.year, run.month)}` }, at);
    rev.source = 'payroll';
    run.reversalEntryId = rev.id;
  }
  run.status = 'cancelled';
  return run;
}

function prPayslipIn(c: MockCompany, runId: string, employeeId: string): Payslip {
  const run = findPrRun(c, runId);
  const line = run.lines.find((l) => l.employeeId === employeeId);
  if (!line) fail(404, 'Цалингийн хуудас олдсонгүй');
  return { companyName: c.name, year: run.year, month: run.month, status: run.status, scheduledDays: run.scheduledDays, line };
}

const PR_ANNUAL_KEYS = ['gross', 'employeeNdsh', 'employerNdsh', 'pitBeforeCredit', 'pitCredit', 'pit', 'net'] as const;

function prAnnualIn(c: MockCompany, year: number): AnnualPayrollReport {
  const rows = new Map<string, AnnualPayrollRow>();
  for (const r of prState(c).runs.filter((x) => x.year === year && x.status === 'posted')) {
    for (const l of r.lines) {
      const cur: AnnualPayrollRow = rows.get(l.employeeId) ?? {
        employeeId: l.employeeId,
        employeeCode: l.employeeCode,
        employeeName: l.employeeName,
        registrationNumber: l.registrationNumber,
        months: 0,
        gross: '0.00',
        employeeNdsh: '0.00',
        employerNdsh: '0.00',
        pitBeforeCredit: '0.00',
        pitCredit: '0.00',
        pit: '0.00',
        net: '0.00',
      };
      cur.months += 1;
      for (const k of PR_ANNUAL_KEYS) cur[k] = new Decimal(cur[k]).plus(l[k]).toFixed(2);
      rows.set(l.employeeId, cur);
    }
  }
  const list = [...rows.values()].sort((a, b) => a.employeeCode.localeCompare(b.employeeCode));
  const sum = (k: (typeof PR_ANNUAL_KEYS)[number]): string => list.reduce((s, r) => s.plus(r[k]), new Decimal(0)).toFixed(2);
  return {
    year,
    rows: list,
    totals: { gross: sum('gross'), employeeNdsh: sum('employeeNdsh'), employerNdsh: sum('employerNdsh'), pitBeforeCredit: sum('pitBeforeCredit'), pitCredit: sum('pitCredit'), pit: sum('pit'), net: sum('net') },
  };
}

function seedDemoPayroll(c: MockCompany): void {
  const unit = (kind: OrgUnitKind, name: string): string => savePrOrgUnitIn(c, null, { kind, name, isActive: true }).id;
  const hq = unit('branch', 'Төв салбар');
  unit('branch', 'Дархан салбар');
  const dep = Object.fromEntries(['Удирдлага', 'Санхүү', 'Борлуулалт', 'Захиргаа'].map((n) => [n, unit('department', n)]));
  const mk = (code: string, lastName: string, firstName: string, registrationNumber: string, position: string, department: string, baseSalary: string, hireDate: string, insuredTypeCode = '01001') =>
    savePrEmployeeIn(c, null, { code, lastName, firstName, registrationNumber, position, branchId: hq, departmentId: dep[department], hireDate, baseSalary, terminationDate: null, insuredTypeCode, accidentRate: null, residency: 'resident', taxpayerNumber: null, ndshInsured: true, pitCreditEligible: true, bankName: 'Хаан банк', bankAccount: null, phone: null, isActive: true });
  mk('А-001', 'Бат', 'Болд', 'УЙ85010112', 'Захирал', 'Удирдлага', '4500000', '2023-01-02');
  mk('А-002', 'Дорж', 'Сараа', 'ЖН90020234', 'Ерөнхий нягтлан бодогч', 'Санхүү', '2200000', '2023-03-01');
  mk('А-003', 'Ганбат', 'Тулга', 'ПК95030356', 'Худалдааны менежер', 'Борлуулалт', '1200000', '2024-06-03');
  mk('А-004', 'Нямаа', 'Оюка', 'РЭ99040478', 'Туслах ажилтан', 'Захиргаа', '650000', '2025-02-10');
  mk('А-005', 'Энх', 'Баяр', 'ШЮ88050590', 'Технологийн захирал', 'Удирдлага', '9000000', '2022-09-01');
  mk('А-006', 'Цэрэн', 'Дулмаа', 'ТО60060601', 'Нярав (тэтгэвэрт гарсан)', 'Захиргаа', '1500000', '2024-01-08', '22011');
  const at = '2026-10-31T12:00:00.000Z';
  postPrRunIn(c, createPrRunIn(c, { year: 2026, month: 10 }).id, at);
}

function seedDemoFixedAssets(c: MockCompany): void {
  const st = faState(c);
  const cat = (code: string) => st.categories.find((x) => x.code === code)!;
  const payable = c.accounts.find((a) => a.code === '3101')!.id;
  const at = (d: string) => `${d}T12:00:00.000Z`;
  const mk = (code: string, name: string, categoryId: string, p: Partial<AssetInput> & Pick<AssetInput, 'acquisitionDate' | 'cost' | 'usefulLifeMonths' | 'taxUsefulLifeMonths'>): FaAsset =>
    saveFaAssetIn(c, null, {
      code,
      name,
      categoryId,
      inServiceDate: p.acquisitionDate,
      salvageValue: '0.00',
      method: 'straight_line',
      decliningFactor: '2',
      openingAccumulatedDepreciation: '0.00',
      openingTaxAccumulatedDepreciation: '0.00',
      openingPeriod: null,
      location: null,
      responsiblePerson: null,
      description: null,
      ...p,
    });
  const laptop = mk('ҮХ-0001', 'MacBook Pro 14"', cat('2104').id, { acquisitionDate: '2026-09-10', cost: '6000000.00', usefulLifeMonths: 60, taxUsefulLifeMonths: 36, location: 'Оффис', responsiblePerson: 'Б. Болд' });
  activateFaAssetIn(c, laptop.id, { acquisitionPosting: 'journal', counterAccountId: payable, partnerId: null }, at('2026-09-10'));
  const furniture = mk('ҮХ-0002', 'Оффисын тавилгын иж бүрдэл', cat('2103').id, { acquisitionDate: '2026-09-20', cost: '3600000.00', usefulLifeMonths: 120, taxUsefulLifeMonths: 120, location: 'Оффис' });
  activateFaAssetIn(c, furniture.id, { acquisitionPosting: 'none', counterAccountId: null, partnerId: null }, at('2026-09-20'));
  const car = mk('ҮХ-0003', 'Toyota Prius', cat('2102').id, {
    acquisitionDate: '2026-08-20',
    cost: '60000000.00',
    salvageValue: '6000000.00',
    usefulLifeMonths: 120,
    taxUsefulLifeMonths: 96,
    responsiblePerson: 'Д. Дорж',
  });
  activateFaAssetIn(c, car.id, { acquisitionPosting: 'none', counterAccountId: null, partnerId: null }, at('2026-08-20'));
  mk('ҮХ-0004', 'Лазер принтер', cat('2104').id, { acquisitionDate: '2026-12-01', cost: '1500000.00', usefulLifeMonths: 36, taxUsefulLifeMonths: 36, description: 'Ноорог' });
  for (const m of [9, 10, 11]) createFaRunIn(c, { year: 2026, month: m }, at(lastDayOf(2026, m)));
}

/* ---------------- Компани ---------------- */

function newCompany(input: CreateCompanyInput, ownerId: string, role: CompanyRole = 'owner', now = new Date()): MockCompany {
  const c: MockCompany = {
    id: uid(),
    name: input.name.trim(),
    registrationNumber: input.registrationNumber,
    isVatPayer: input.isVatPayer,
    fiscalYearStartMonth: input.fiscalYearStartMonth,
    startYear: input.startYear,
    members: [{ userId: ownerId, role }],
    accounts: buildAccounts(),
    periods: periodsForFiscalYear(input.startYear, input.fiscalYearStartMonth),
    entries: [],
    numberSeq: {},
    postSeq: 0,
    partners: [],
    partnerSeq: 0,
    cashAccounts: [],
    templates: [],
    cashDocs: [],
    docSeq: {},
    // Гэрээ: компани үүсэхэд 30 хоногийн туршилт (Бизнес багц) автоматаар үүснэ
    subscription: newTrialSubscription(uid(), now),
    billingInvoices: [],
    statementLines: {},
  };
  seedTemplates(c);
  return c;
}

/* ---------------- Эхний үлдэгдэл ---------------- */

const activeOpeningEntry = (c: MockCompany): StoredEntry | undefined =>
  c.entries.find((e) => e.source === 'opening' && e.status === 'posted' && !e.reversalOfId);

function firstOpenPeriodStart(c: MockCompany): string | null {
  const open = c.periods.filter((p) => p.status === 'open').sort((a, b) => a.startDate.localeCompare(b.startDate));
  return open[0]?.startDate ?? null;
}

function openingBalancesOf(c: MockCompany): OpeningBalances {
  const e = activeOpeningEntry(c);
  const defaultDate = firstOpenPeriodStart(c);
  const byId = new Map(c.accounts.map((a) => [a.id, a]));
  const lines = (e?.lines ?? []).map((l) => ({
    accountId: l.accountId,
    accountCode: byId.get(l.accountId)?.code ?? '',
    accountName: byId.get(l.accountId)?.name ?? '',
    partnerId: l.partnerId,
    partnerName: partnerNameOf(c, l.partnerId),
    debit: l.debit,
    credit: l.credit,
  }));
  const totals = openingBalanceTotals(lines);
  return {
    entry: e ? { id: e.id, number: e.number ?? '', date: e.date, postedAt: e.postedAt } : null,
    defaultDate,
    editable: e ? periodFor(c, e.date)?.status === 'open' : defaultDate !== null,
    lines,
    totalDebit: totals.totalDebit,
    totalCredit: totals.totalCredit,
  };
}

/**
 * PUT /statements/opening-balances: бүх шалгалтыг эхэлж хийнэ (transaction-тэй адил — хагас өөрчлөлтгүй),
 * дараа нь хуучныг сторнодож (огноо нь хуучин бичилтийн огноо) шинийг батална.
 */
export function saveOpeningBalancesIn(c: MockCompany, input: OpeningBalancesInput, postedAt = nowIso()): OpeningBalances {
  const data = parse(OpeningBalancesInput, input);
  const lines = data.lines.filter((l) => !new Decimal(l.debit).isZero() || !new Decimal(l.credit).isZero());
  const byId = new Map(c.accounts.map((a) => [a.id, a]));
  const errors: string[] = [];
  lines.forEach((l, i) => {
    const a = byId.get(l.accountId);
    if (!a) errors.push(`${i + 1}-р мөр: данс олдсонгүй`);
    else if (a.isGroup) errors.push(`${i + 1}-р мөр: ${a.code} бүлэг дансанд үлдэгдэл оруулах боломжгүй`);
    else if (!a.isActive) errors.push(`${i + 1}-р мөр: ${a.code} данс идэвхгүй байна`);
    if (l.partnerId) {
      const p = c.partners.find((x) => x.id === l.partnerId);
      if (!p) errors.push(`${i + 1}-р мөр: харилцагч олдсонгүй`);
      else if (!p.isActive) errors.push(`${i + 1}-р мөр: «${p.name}» харилцагч идэвхгүй байна`);
    }
  });
  if (errors.length) fail(400, errors);
  const totals = openingBalanceTotals(lines);
  if (!new Decimal(totals.difference).isZero()) {
    fail(
      400,
      `Дебит (${formatMoney(totals.totalDebit)}), кредитийн (${formatMoney(totals.totalCredit)}) нийлбэр тэнцэхгүй байна. Зөрүү: ${formatMoney(totals.difference)}`,
    );
  }

  const current = activeOpeningEntry(c);
  if (!current && lines.length === 0) return openingBalancesOf(c);
  const date = data.date ?? current?.date ?? firstOpenPeriodStart(c);
  if (!date) fail(400, 'Нээлттэй тайлант үе алга. Тайлант үе цэснээс шинэ жил нээнэ үү.');
  if (current) {
    const p = periodFor(c, current.date);
    if (!p || p.status === 'closed')
      fail(409, `Одоогийн эхний үлдэгдлийн бичилтийн (${current.number}, ${current.date}) тайлант үе хаагдсан тул өөрчлөх боломжгүй`);
  }
  if (lines.length) {
    const p = periodFor(c, date);
    if (!p) fail(400, `${date} огноонд тохирох тайлант үе бүртгэгдээгүй байна. Тайлант үе цэснээс шинэ жил нээнэ үү.`);
    if (p.status === 'closed') fail(409, `${p.year} оны ${p.month}-р сарын тайлант үе хаагдсан байна`);
    const earlier = c.entries.find((e) => e.source !== 'opening' && e.status !== 'draft' && e.number && e.date < date);
    if (earlier)
      fail(409, `${date}-ээс өмнө батлагдсан бичилт (${earlier.number}, ${earlier.date}) байгаа тул энэ огноогоор эхний үлдэгдэл оруулах боломжгүй`);
  }

  if (current) {
    reverseEntry(c, current.id, { date: current.date, description: `Сторно: ${current.number} — ${OPENING_DESCRIPTION}` }, postedAt);
  }
  if (lines.length) {
    const entry: StoredEntry = {
      id: uid(),
      number: null,
      date,
      description: OPENING_DESCRIPTION,
      reference: null,
      status: 'draft',
      createdAt: postedAt,
      postedAt: null,
      reversalOfId: null,
      reversedById: null,
      postSeq: null,
      sourceDocumentId: null,
      source: 'opening',
      lines: lines.map((l, i) => ({
        id: uid(),
        lineNo: i + 1,
        accountId: l.accountId,
        debit: new Decimal(l.debit).toFixed(2),
        credit: new Decimal(l.credit).toFixed(2),
        description: null,
        partnerId: l.partnerId ?? null,
      })),
    };
    c.entries.push(entry);
    postEntry(c, entry.id, postedAt);
  }
  return openingBalancesOf(c);
}

/* ---------------- Тайлангийн мөрийн холбоос ---------------- */

function mappingRowOf(a: Account, own: string | null, r: ResolvedMapping | undefined): AccountMappingRow {
  const line = r?.lineCode ? LINE_BY_CODE.get(r.lineCode) : undefined;
  return {
    accountId: a.id,
    code: a.code,
    name: a.name,
    type: a.type,
    isGroup: a.isGroup,
    ownLineCode: own,
    lineCode: r?.lineCode ?? null,
    lineName: line?.name ?? null,
    statement: line?.statement ?? null,
    origin: r?.origin ?? null,
  };
}

function accountMappingOf(c: MockCompany): AccountMappingReport {
  const resolved = resolveMapping(c.accounts, c.statementLines);
  return {
    lines: ALL_LINES.map((l) => ({
      code: l.code,
      ref: l.ref,
      name: l.name,
      statement: l.statement,
      kind: l.kind,
      level: l.level,
      nature: l.nature,
      section: l.section,
    })),
    accounts: [...c.accounts]
      .sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0))
      .map((a) => mappingRowOf(a, c.statementLines[a.id] ?? null, resolved.get(a.id))),
  };
}

/* ---------------- Захиалга ---------------- */

const toBillingInvoice = (d: BillingInvoiceDetail): BillingInvoice => ({
  id: d.id,
  number: d.number,
  planCode: d.planCode,
  planName: d.planName,
  period: d.period,
  amount: d.amount,
  status: d.status,
  createdAt: d.createdAt,
  expiresAt: d.expiresAt,
  paidAt: d.paidAt,
  ebarimt: d.ebarimt,
});

/** Хугацаа нь дууссан төлөвийг хадгална (trialing → grace → read_only) */
function refreshSubscription(c: MockCompany, now: Date): SubscriptionInfo {
  if (c.subscription) c.subscription = advanceSubscription(c.subscription, now);
  return subscriptionInfo(c.subscription, now);
}

/** pending нэхэмжлэхийг шалгана: mock-д `payDelayMs`-ийн дараа төлөгдсөнд тооцно, эс бөгөөс хугацаа дуусвал expired */
function checkInvoice(c: MockCompany, inv: BillingInvoiceDetail, now: Date, payDelayMs: number): void {
  if (inv.status !== 'pending') return;
  if (now.getTime() - new Date(inv.createdAt).getTime() >= payDelayMs) {
    const plan = findPlan(inv.planCode);
    inv.status = 'paid';
    inv.paidAt = now.toISOString();
    const n = inv.number.replace(/D/g, '');
    const b2b = c.isVatPayer;
    inv.ebarimt = {
      status: 'issued',
      type: b2b ? 'B2B_RECEIPT' : 'B2C_RECEIPT',
      ddtd: `3${n}${inv.id.replaceAll('-', '').slice(0, 20)}`,
      lottery: b2b ? null : `AB ${n.slice(-8).padStart(8, '0')}`,
      qrData: `MOCK-EBARIMT-${inv.number}-${inv.id.slice(0, 8)}`,
      issuedAt: now.toISOString(),
      error: null,
    };
    if (plan) {
      const sub = c.subscription ? advanceSubscription(c.subscription, now) : { ...newTrialSubscription(uid(), now, 0), period: null };
      c.subscription = extendSubscription(sub, plan, inv.period, now);
    }
  } else if (inv.expiresAt && new Date(inv.expiresAt) <= now) {
    inv.status = 'expired';
  }
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

export function buildSeedDb(now = new Date()): MockDb {
  const user: MockUser = { id: uid(), ...DEMO_USER };
  // Туршилт 25 хоногийн өмнө эхэлсэн → 5 хоног үлдсэн (толгойн badge анхааруулгын өнгөтэй)
  const demo = newCompany(
    { name: 'Сайн Сан ХХК', registrationNumber: '6543210', isVatPayer: true, fiscalYearStartMonth: 1, startYear: 2026 },
    user.id,
    'owner',
    new Date(now.getTime() - 25 * DAY_MS),
  );
  const codeToId = new Map(demo.accounts.map((a) => [a.code, a.id]));

  const partnerByRegNo = new Map<string, string>();
  for (const p of PARTNER_SEED) {
    const created = createPartnerIn(
      demo,
      {
        type: p.type,
        name: p.name,
        registrationNumber: p.registrationNumber,
        bankAccounts: p.registrationNumber === '2765432' ? ['5012345678'] : [],
        isVatPayer: p.isVatPayer,
        isCustomer: p.isCustomer,
        isSupplier: p.isSupplier,
        phone: p.phone ?? null,
        email: p.email ?? null,
        address: p.address ?? null,
        note: p.note ?? null,
      },
      '2026-01-02T09:00:00.000Z',
      p.isActive ?? true,
    );
    partnerByRegNo.set(p.registrationNumber, created.id);
  }

  for (const s of DEMO_ENTRIES) {
    const at = `${s.date}T09:00:00.000Z`;
    const e = createEntry(
      demo,
      {
        date: s.date,
        description: s.description,
        reference: s.reference,
        lines: s.lines.map(([code, debit, credit, description, partner]) => ({
          accountId: codeToId.get(code)!,
          debit,
          credit,
          description,
          partnerId: partner ? (partnerByRegNo.get(partner) ?? null) : null,
        })),
      },
      at,
    );
    if (s.status === 'posted') {
      postEntry(demo, e.id, at);
      if (s.reverseOn) reverseEntry(demo, e.id, { date: s.reverseOn }, `${s.reverseOn}T10:00:00.000Z`);
    }
  }

  const cashByCode = new Map<string, string>();
  for (const a of CASH_ACCOUNT_SEED) {
    const created = createCashAccountIn(demo, {
      kind: a.kind,
      name: a.name,
      accountId: codeToId.get(a.accountCode)!,
      bankName: a.bankName ?? null,
      bankAccountNumber: a.bankAccountNumber ?? null,
    });
    cashByCode.set(a.accountCode, created.id);
  }

  for (const d of DEMO_CASH_DOCS) {
    const at = `${d.date}T11:00:00.000Z`;
    const template = demo.templates.find((t) => t.code === d.template)!;
    const doc = createCashDocIn(
      demo,
      {
        type: d.type,
        cashBankAccountId: cashByCode.get(d.account)!,
        date: d.date,
        templateId: template.id,
        counterAccountId: template.counterAccountId,
        partnerId: d.partner ? (partnerByRegNo.get(d.partner) ?? null) : null,
        amount: d.amount,
        description: d.description,
        personName: d.personName ?? null,
      },
      at,
    );
    if (d.status === 'posted') postCashDocIn(demo, doc.id, at);
  }

  seedDemoInventory(demo);
  seedDemoFixedAssets(demo);
  seedDemoPayroll(demo);

  // 1, 2-р сарыг хаасан
  for (const p of demo.periods) if (p.year === 2026 && p.month <= 2) p.status = 'closed';

  // Туршилт 40 хоногийн өмнө эхэлсэн → туршилт + 7 хоногийн grace дууссан → read_only (402-ийг шалгахад)
  const second = newCompany(
    { name: 'Хөх Тэнгэр Трейд ХХК', registrationNumber: '5123456', isVatPayer: false, fiscalYearStartMonth: 1, startYear: 2026 },
    user.id,
    'accountant',
    new Date(now.getTime() - 40 * DAY_MS),
  );
  const sId = new Map(second.accounts.map((a) => [a.code, a.id]));
  const e1 = createEntry(
    second,
    {
      date: '2026-10-01',
      description: 'Эхний хөрөнгө оруулалт',
      lines: [
        { accountId: sId.get('1101')!, debit: '8000000.00', credit: '0.00' },
        { accountId: sId.get('5101')!, debit: '0.00', credit: '8000000.00' },
      ],
    },
    '2026-10-01T09:00:00.000Z',
  );
  postEntry(second, e1.id, '2026-10-01T09:00:00.000Z');
  createCashAccountIn(second, { kind: 'cash', name: 'Касс', accountId: sId.get('1101')! });

  // Платформын админ самбарт зориулсан нэмэлт хэрэглэгч, компани
  user.createdAt = new Date(now.getTime() - 40 * DAY_MS).toISOString();
  user.lastLoginAt = now.toISOString();
  const bold: MockUser = { id: uid(), email: 'bold@altangobi.mn', fullName: 'Болд Ганбаатар', password: 'demo1234', createdAt: new Date(now.getTime() - 27 * DAY_MS).toISOString(), lastLoginAt: new Date(now.getTime() - 2 * DAY_MS).toISOString() };
  const sarnai: MockUser = { id: uid(), email: 'sarnai@khukhtenger.mn', fullName: 'Сарнай Цэндээ', password: 'demo1234', isActive: true, createdAt: new Date(now.getTime() - 90 * DAY_MS).toISOString(), lastLoginAt: new Date(now.getTime() - 5 * DAY_MS).toISOString() };
  const old: MockUser = { id: uid(), email: 'old@example.mn', fullName: 'Хуучин Хэрэглэгч', password: 'demo1234', isActive: false, createdAt: new Date(now.getTime() - 200 * DAY_MS).toISOString(), lastLoginAt: null };
  const altan = newCompany({ name: 'Алтан Говь ХХК', registrationNumber: '7001122', isVatPayer: false, fiscalYearStartMonth: 1, startYear: 2026 }, bold.id, 'owner', new Date(now.getTime() - 27 * DAY_MS));
  altan.createdAt = new Date(now.getTime() - 27 * DAY_MS).toISOString();
  const khukh = newCompany({ name: 'Хөх Тэнгэр ХХК', registrationNumber: '7003344', isVatPayer: true, fiscalYearStartMonth: 1, startYear: 2026 }, sarnai.id, 'owner', new Date(now.getTime() - 90 * DAY_MS));
  khukh.createdAt = new Date(now.getTime() - 90 * DAY_MS).toISOString();
  khukh.members.push({ userId: bold.id, role: 'accountant' });
  khukh.subscription = extendSubscription(khukh.subscription!, findPlan('starter')!, 'monthly', new Date(now.getTime() - 20 * DAY_MS));

  return { version: 3, users: [user, bold, sarnai, old], companies: [demo, second, altan, khukh], billingSeq: {} };
}

/** v2 (billing, statements-ээс өмнөх) өгөгдлийг шинэ талбаруудаар нөхнө */
function migrateDb(db: Omit<MockDb, 'version'> & { version: number }): MockDb {
  for (const c of db.companies) {
    c.subscription ??= newTrialSubscription(uid(), new Date());
    c.billingInvoices ??= [];
    c.statementLines ??= {};
  }
  db.billingSeq ??= {};
  return { ...db, version: 3 };
}

function loadDb(): MockDb {
  for (const k of LEGACY_DB_KEYS) safeStorage.remove(k);
  const raw = safeStorage.get(DB_KEY);
  if (raw) {
    try {
      const db = JSON.parse(raw) as Omit<MockDb, 'version'> & { version: number };
      if (db && (db.version === 2 || db.version === 3) && Array.isArray(db.users) && Array.isArray(db.companies)) return migrateDb(db);
    } catch {
      /* эвдэрсэн өгөгдөл — шинээр үүсгэнэ */
    }
  }
  return buildSeedDb();
}

/** Mock өгөгдлийг анхны байдалд нь оруулна (хуудсыг дахин ачаалах шаардлагатай) */
export function resetMockData(): void {
  safeStorage.remove(DB_KEY);
  safeStorage.remove(SESSION_KEY);
}

/* ------------------------------------------------------------------ */
/* ApiClient хэрэгжүүлэлт                                              */
/* ------------------------------------------------------------------ */

export type MockApiOptions = {
  /** Хиймэл саатал (ms) [min, max]. Тестэд [0, 0]. */
  latency?: [number, number];
  /** localStorage-д хадгалах эсэх */
  persist?: boolean;
  db?: MockDb;
  /** Billing-ийн цаг (тестэд удирдана) */
  now?: () => Date;
  /** Нэхэмжлэх үүссэнээс хэдэн ms-ийн дараа төлөв шалгалтад "төлөгдсөн" болох */
  payDelayMs?: number;
};

const pendingInvitations = (c: MockCompany, now: Date): MockInvitation[] =>
  (c.invitations ?? []).filter((i) => i.status === 'pending' && new Date(i.expiresAt) > now);

const publicInvitation = ({ token: _t, status: _s, ...rest }: MockInvitation): InvitationDto => rest;

/**
 * Excel импорт (mock). Харилцагч, бараа, эхний үлдэгдлийг жинхэнээр үүсгэнэ; ажилтан, үндсэн хөрөнгийг зөвхөн
 * шалгаж тоолно (mock-ийн нарийн бүтцэд хөндлөнгөөс орохгүйн тулд). Алдаатай бол dryRun=false үед 400 + body.
 */
function importDataIn(c: MockCompany, kind: DataImportKind, body: { rows: unknown[]; date?: string }, dryRun: boolean): DataImportResult {
  const rows = Array.isArray(body?.rows) ? body.rows : fail(400, 'rows массив байх ёстой');
  if (rows.length < 1 || rows.length > 5000) fail(400, 'Мөрийн тоо 1–5000 байна');
  const accounts = new Map(c.accounts.map((a) => [a.code, { id: a.id, isGroup: a.isGroup, isActive: a.isActive }]));
  const partners = new Map<string, { id: string; isActive: boolean }>();
  for (const p of c.partners) {
    partners.set(p.code.toUpperCase(), { id: p.id, isActive: p.isActive });
    if (p.registrationNumber) partners.set(p.registrationNumber.toUpperCase(), { id: p.id, isActive: p.isActive });
  }
  const v = validateImportRows(kind, rows, {
    partnerRegnos: new Set(c.partners.map((p) => p.registrationNumber?.toUpperCase()).filter((x): x is string => !!x)),
    itemCodes: new Set((c.inventory?.items ?? []).map((i) => i.code.toLowerCase())),
    employeeCodes: new Set((c.payroll?.employees ?? []).map((e) => String(e.code).toLowerCase())),
    assetCodes: new Set((c.fixedAssets?.assets ?? []).map((a) => String(a.code).toLowerCase())),
    accounts,
    partners,
  });
  const result: DataImportResult = { kind, dryRun, total: rows.length, created: 0, errors: v.errors, totals: v.totals };
  if (dryRun) return result;
  if (v.errors.length) throw Object.assign(new ApiRequestError(400, 'Импортын файлд алдаа байна'), { body: result });
  const d = v.parsed as Record<string, any>[];
  if (kind === 'partners') {
    for (const r of d) createPartnerIn(c, CreatePartnerInput.parse({ ...r, bankAccounts: r.bankAccount ? [r.bankAccount] : [] }));
  } else if (kind === 'items') {
    for (const r of d) {
      saveItemIn(c, null, ItemInput.parse({ ...r, inventoryAccountId: r.inventoryAccountCode ? accounts.get(r.inventoryAccountCode)?.id : null }));
    }
  } else if (kind === 'opening_balances') {
    saveOpeningBalancesIn(c, {
      date: body.date,
      lines: d.map((r) => ({
        accountId: accounts.get(r.accountCode)!.id,
        partnerId: r.partner ? (partners.get(String(r.partner).toUpperCase())?.id ?? null) : null,
        debit: r.debit,
        credit: r.credit,
      })),
    });
  }
  return { ...result, created: d.length };
}

/** Нэг компанийн самбар (getDashboard болон бүх компанийн самбар хуваалцана) */
function dashboardFor(c: MockCompany, d: string) {
  const st = invState(c);
  const inv = c.inventory;
  const items = arapItemsIn(c, d);
  const invValue = inv && inv.items.length > 0 ? inv.movements.filter((m) => m.date <= d).reduce((s, m) => s.plus(m.amount), new Decimal(0)).toFixed(2) : null;
  return buildDashboard({
    date: d,
    fiscalYearStartMonth: c.fiscalYearStartMonth,
    accounts: c.accounts,
    cashAccounts: c.cashAccounts,
    entries: c.entries.map((e) => ({ ...e, date: ledgerDate(e) })),
    invoices: st.invoices.map((v) => ({ kind: v.kind, status: v.status, date: v.date, partnerId: v.partnerId, net: v.lines.reduce((s, l) => s.plus(l.net), new Decimal(0)).toFixed(2) })),
    partners: c.partners,
    draftCashDocs: c.cashDocs.filter((x) => x.status === 'draft').length,
    newBankLines: bankStateOf(c).lines.filter((l) => l.status === 'new').length,
    periods: c.periods,
    openItems: items,
    arap: buildSummary(items, d, arapUnassigned(c)),
    inventoryValue: invValue,
    dueRecurringEntries: dueRecurringIn(c, d).length,
  });
}

export function createMockApi(options: MockApiOptions = {}): ApiClient {
  const [minMs, maxMs] = options.latency ?? [120, 380];
  const persist = options.persist ?? true;
  const clock = options.now ?? (() => new Date());
  const payDelayMs = options.payDelayMs ?? DEFAULT_PAY_DELAY_MS;
  const db: MockDb = options.db ?? (persist ? loadDb() : buildSeedDb(clock()));
  const tokens = new Map<string, string>();
  /** Iteration 11: ханш (persist хийхгүй) */
  const fxRates = new Map<string, ExchangeRate[]>();

  const save = () => {
    if (persist) safeStorage.set(DB_KEY, JSON.stringify(db));
  };
  // Шинээр seed хийсэн бол шууд хадгална (хуудас дахин ачаалахад id-ууд өөрчлөгдөхгүй, session сэргэнэ)
  save();
  const delay = () =>
    new Promise<void>((r) => {
      const ms = minMs + Math.random() * Math.max(0, maxMs - minMs);
      if (ms <= 0) r();
      else setTimeout(r, ms);
    });

  const userDto = (u: MockUser): UserDto => ({ id: u.id, email: u.email, fullName: u.fullName });
  const issueToken = (u: MockUser): AuthResponse => {
    const token = `mock.${uid()}`;
    tokens.set(token, u.id);
    tokenStore.set(token);
    safeStorage.set(SESSION_KEY, u.id);
    return { accessToken: token, user: userDto(u) };
  };

  /** mfaToken -> userId (mock: хугацаа дуусдаггүй) */
  const mfaTokens = new Map<string, string>();
  const mfaFailures = new Map<string, number>();
  /** reset token -> { userId, expiresAt } (нэг удаагийн) */
  const resetTokens = new Map<string, { userId: string; expiresAt: number }>();

  const pushAudit = (c: MockCompany | null, user: MockUser | null, action: string, extra: Partial<AuditEntry> = {}) => {
    if (!c) return;
    const list = (c.audit ??= []);
    list.unshift({
      id: uid(),
      at: clock().toISOString(),
      userId: user?.id ?? null,
      userName: user?.fullName ?? null,
      userEmail: user?.email ?? null,
      action,
      method: null,
      path: null,
      entityId: null,
      statusCode: null,
      ip: '127.0.0.1',
      meta: null,
      ...extra,
    });
    if (list.length > 500) list.length = 500;
  };
  /** Хэрэглэгчийн бүх компанид (company_id-тай түүх) */
  const auditUser = (user: MockUser, action: string) => {
    for (const c of db.companies) if (c.members.some((m) => m.userId === user.id)) pushAudit(c, user, action);
  };

  const findInvitation = (token: string): { company: MockCompany; inv: MockInvitation } => {
    for (const company of db.companies) {
      const inv = company.invitations?.find((i) => i.token === token);
      if (!inv) continue;
      if (inv.status !== 'pending' || new Date(inv.expiresAt) <= clock()) fail(410, 'Урилгын хугацаа дууссан, цуцлагдсан эсвэл аль хэдийн ашиглагдсан байна');
      return { company, inv };
    }
    return fail(404, 'Урилга олдсонгүй');
  };

  const currentUser = (): MockUser => {
    const token = tokenStore.get();
    const userId = token ? tokens.get(token) : undefined;
    const user = userId ? db.users.find((u) => u.id === userId) : undefined;
    if (!user) fail(401, 'Нэвтрэх шаардлагатай');
    return user;
  };

  const summaryFor = (c: MockCompany, userId: string): CompanySummary => ({
    id: c.id,
    name: c.name,
    registrationNumber: c.registrationNumber,
    isVatPayer: c.isVatPayer,
    role: c.members.find((m) => m.userId === userId)!.role,
  });

  const myCompanies = (u: MockUser) =>
    db.companies
      .filter((c) => c.members.some((m) => m.userId === u.id))
      .map((c) => summaryFor(c, u.id))
      .sort((a, b) => a.name.localeCompare(b.name, 'mn'));

  /** X-Company-Id-г шалгаж компанийг буцаана */
  const tenant = (): { company: MockCompany; role: CompanyRole } => {
    const user = currentUser();
    const companyId = companyStore.get();
    if (!companyId) fail(400, 'Компани сонгоогүй байна');
    const company = db.companies.find((c) => c.id === companyId);
    const member = company?.members.find((m) => m.userId === user.id);
    if (!company || !member) fail(403, 'Энэ компанийн мэдээлэлд хандах эрх танд байхгүй');
    return { company, role: member.role };
  };

  const requireRole = (role: CompanyRole, allowed: CompanyRole[]) => {
    if (!allowed.includes(role)) fail(403, 'Энэ үйлдлийг хийх эрх танд байхгүй');
  };
  const WRITERS: CompanyRole[] = ['owner', 'chief_accountant', 'accountant'];
  /** Харилцагч, мөнгөн хөрөнгө: кассчин мөн бичнэ */
  const TREASURY_WRITERS: CompanyRole[] = ['owner', 'chief_accountant', 'accountant', 'cashier'];

  /** Платформын админ: is_platform_admin + 2FA, эс бөгөөс 403 */
  const adminCtx = (): adminLogic.AdminCtx => {
    const actor = currentUser();
    if (!userIsAdmin(actor)) fail(403, 'Платформын админ эрх шаардлагатай');
    if (!userHasMfa(actor)) fail(403, 'Админ үйлдэлд 2FA заавал');
    return {
      db,
      now: clock(),
      actor,
      audit: (c, action, meta) => pushAudit(c as MockCompany, actor, action, { meta }),
      userFlags: (u) => ({ isPlatformAdmin: userIsAdmin(u as MockUser), mfaEnabled: userHasMfa(u as MockUser) }),
    };
  };

  /** Тодорхой үүрэгтэй гишүүн (захиалгын хоригоос үл хамаарна — billing endpoint) */
  const member = (allowed: CompanyRole[]): MockCompany => {
    const { company, role } = tenant();
    requireRole(role, allowed);
    return company;
  };

  /** Бичих эрхтэй tenant. read_only/cancelled захиалгатай бол 402 (гэрээ: GET-ээс бусад tenant хүсэлт) */
  const writer = (allowed: CompanyRole[]): MockCompany => {
    const { company, role } = tenant();
    if (!refreshSubscription(company, clock()).canWrite) {
      save();
      subscriptionEvents.emitPaymentRequired();
      throw new PaymentRequiredError();
    }
    requireRole(role, allowed);
    return company;
  };

  const checkRange = (from: string, to: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) fail(400, 'Огноо YYYY-MM-DD форматтай байна');
    if (from > to) fail(400, 'Эхлэх огноо дуусах огнооноос хойш байж болохгүй');
  };

  /** Async + саатал + хуулбар; алдаа ApiRequestError хэлбэрээр */
  const run = async <T>(fn: () => T, mutate = false): Promise<T> => {
    await delay();
    const result = fn();
    if (mutate) save();
    return clone(result);
  };

  const api: ApiClient = {
    /* Auth */
    register: (input) =>
      run(() => {
        const data = parse(RegisterInput, input);
        const email = data.email.trim().toLowerCase();
        if (db.users.some((u) => u.email === email)) fail(409, 'Энэ имэйл хаягаар бүртгэл аль хэдийн үүссэн байна');
        const user: MockUser = { id: uid(), email, fullName: data.fullName.trim(), password: data.password };
        db.users.push(user);
        return issueToken(user);
      }, true),

    login: (input) =>
      run(() => {
        const data = parse(LoginInput, input);
        const email = data.email.trim().toLowerCase();
        const user = db.users.find((u) => u.email === email && u.password === data.password);
        if (!user || user.isActive === false) fail(401, 'Имэйл эсвэл нууц үг буруу байна');
        if (user.mfa?.enabled) {
          const mfaToken = `mfa.${uid()}`;
          mfaTokens.set(mfaToken, user.id);
          return { mfaRequired: true as const, mfaToken };
        }
        auditUser(user, AuditAction.loginSuccess);
        user.lastLoginAt = clock().toISOString();
        return issueToken(user);
      }, true),

    loginMfa: (input) =>
      run(() => {
        const data = parse(MfaLoginInput, input);
        const userId = mfaTokens.get(data.mfaToken);
        const user = userId ? db.users.find((u) => u.id === userId) : undefined;
        if (!user?.mfa?.enabled) fail(401, 'Баталгаажуулалтын хугацаа дууссан. Дахин нэвтэрнэ үү.');
        if ((mfaFailures.get(user.id) ?? 0) >= 5) fail(429, 'Олон удаа буруу код оруулсан тул түр хаагдлаа. 15 минутын дараа дахин оролдоно уу.');
        const res = checkMfaCode(data.code, user.mfa.recoveryCodes);
        if (!res.ok) {
          mfaFailures.set(user.id, (mfaFailures.get(user.id) ?? 0) + 1);
          auditUser(user, AuditAction.mfaChallengeFailed);
          save();
          fail(401, 'Баталгаажуулах код буруу байна');
        }
        mfaFailures.delete(user.id);
        mfaTokens.delete(data.mfaToken);
        user.mfa.recoveryCodes = res.remaining;
        if (res.recoveryUsed) auditUser(user, AuditAction.mfaRecoveryCodeUsed);
        auditUser(user, AuditAction.loginSuccess);
        return issueToken(user);
      }, true),

    forgotPassword: (input) =>
      run(() => {
        const data = parse(ForgotPasswordInput, input);
        const email = data.email.trim().toLowerCase();
        const user = db.users.find((u) => u.email === email);
        if (user) {
          for (const [t, v] of resetTokens) if (v.userId === user.id) resetTokens.delete(t);
          const token = `rst.${uid()}${uid()}`;
          resetTokens.set(token, { userId: user.id, expiresAt: clock().getTime() + PASSWORD_RESET_TTL_MINUTES * 60_000 });
          // Mock: имэйл илгээгдэхгүй тул холбоосыг консольд гаргана
          console.info(`[mock] Нууц үг сэргээх холбоос: ${typeof window !== 'undefined' ? window.location.origin : ''}/reset-password?token=${token}`);
        }
      }),

    resetPassword: (input) =>
      run(() => {
        const data = parse(ResetPasswordInput, input);
        const rec = resetTokens.get(data.token);
        resetTokens.delete(data.token);
        const user = rec && rec.expiresAt > clock().getTime() ? db.users.find((u) => u.id === rec.userId) : undefined;
        if (!user) fail(400, 'Холбоос буруу эсвэл хугацаа дууссан байна');
        user.password = data.password;
        for (const [t, id] of [...tokens]) if (id === user.id) tokens.delete(t);
      }, true),

    changePassword: (input) =>
      run(() => {
        const user = currentUser();
        const data = parse(ChangePasswordInput, input);
        if (user.password !== data.currentPassword) fail(400, 'Одоогийн нууц үг буруу байна');
        user.password = data.newPassword;
      }, true),

    getMfaStatus: () =>
      run(() => {
        const m = currentUser().mfa;
        return { enabled: !!m?.enabled, enabledAt: m?.enabled ? m.enabledAt : null, recoveryCodesRemaining: m?.enabled ? m.recoveryCodes.length : 0 };
      }),

    setupMfa: () =>
      run(() => {
        const user = currentUser();
        if (user.mfa?.enabled) fail(409, '2FA аль хэдийн идэвхтэй байна');
        const secret = generateMfaSecret();
        user.mfa = { secret, enabled: false, enabledAt: null, recoveryCodes: [] };
        return { secret, otpauthUrl: `otpauth://totp/Sanhuu:${encodeURIComponent(user.email)}?secret=${secret}&issuer=Sanhuu` };
      }, true),

    enableMfa: (input) =>
      run(() => {
        const user = currentUser();
        const data = parse(MfaCodeInput, input);
        if (!user.mfa || user.mfa.enabled) fail(409, '2FA тохируулаагүй байна эсвэл аль хэдийн идэвхтэй');
        if (!/^\d{6}$/.test(data.code)) fail(401, 'Баталгаажуулах код буруу байна');
        user.mfa.enabled = true;
        user.mfa.enabledAt = clock().toISOString();
        user.mfa.recoveryCodes = generateRecoveryCodes();
        auditUser(user, AuditAction.mfaEnabled);
        return { recoveryCodes: [...user.mfa.recoveryCodes] };
      }, true),

    disableMfa: (input) =>
      run(() => {
        const user = currentUser();
        const data = parse(MfaDisableInput, input);
        if (!user.mfa?.enabled) fail(409, '2FA идэвхгүй байна');
        if (user.password !== data.password) fail(401, 'Нууц үг буруу байна');
        if (!checkMfaCode(data.code, user.mfa.recoveryCodes).ok) fail(401, 'Баталгаажуулах код буруу байна');
        delete user.mfa;
        auditUser(user, AuditAction.mfaDisabled);
      }, true),

    regenerateRecoveryCodes: (input) =>
      run(() => {
        const user = currentUser();
        const data = parse(MfaCodeInput, input);
        if (!user.mfa?.enabled) fail(409, '2FA идэвхгүй байна');
        if (!checkMfaCode(data.code, user.mfa.recoveryCodes).ok) fail(401, 'Баталгаажуулах код буруу байна');
        user.mfa.recoveryCodes = generateRecoveryCodes();
        auditUser(user, AuditAction.mfaRecoveryCodesRegenerated);
        return { recoveryCodes: [...user.mfa.recoveryCodes] };
      }, true),

    refresh: () =>
      run(() => {
        const userId = safeStorage.get(SESSION_KEY);
        const user = userId ? db.users.find((u) => u.id === userId) : undefined;
        if (!user) fail(401, 'Нэвтрэх хугацаа дууссан байна');
        return issueToken(user);
      }),

    logout: () =>
      run(() => {
        const token = tokenStore.get();
        if (token) tokens.delete(token);
        tokenStore.set(null);
        safeStorage.remove(SESSION_KEY);
      }),

    me: () =>
      run(() => {
        const user = currentUser();
        return { user: userDto(user), companies: myCompanies(user), mfaEnabled: userHasMfa(user), isPlatformAdmin: userIsAdmin(user) };
      }),

    /* Companies */
    listCompanies: () => run(() => myCompanies(currentUser())),

    createCompany: (input) =>
      run(() => {
        const user = currentUser();
        const data = parse(CreateCompanyInput, input);
        if (db.companies.some((c) => c.registrationNumber === data.registrationNumber))
          fail(409, 'Энэ регистрийн дугаартай компани бүртгэлтэй байна');
        const c = newCompany(data, user.id, 'owner', clock());
        db.companies.push(c);
        return summaryFor(c, user.id);
      }, true),

    getCompany: (id) =>
      run(() => {
        const user = currentUser();
        const c = db.companies.find((x) => x.id === id);
        if (!c) fail(404, 'Компани олдсонгүй');
        if (!c.members.some((m) => m.userId === user.id)) fail(403, 'Энэ компанид хандах эрх танд байхгүй');
        return summaryFor(c, user.id);
      }),

    /* Accounts */
    listAccounts: () =>
      run(() => [...tenant().company.accounts].sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0))),

    createAccount: (input) =>
      run(() => {
        const company = writer(['owner', 'chief_accountant']);
        const data = parse(CreateAccountInput, input);
        if (company.accounts.some((a) => a.code === data.code)) fail(409, `${data.code} кодтой данс бүртгэлтэй байна`);
        let parentId: string | null = null;
        if (data.parentId) {
          const parent = company.accounts.find((a) => a.id === data.parentId);
          if (!parent) fail(400, 'Эцэг данс олдсонгүй');
          if (!parent.isGroup) fail(400, 'Эцэг данс нь бүлэг данс байх ёстой');
          if (parent.type !== data.type) fail(400, 'Эцэг данс ижил төрлийн байх ёстой');
          parentId = parent.id;
        }
        const account: Account = {
          id: uid(),
          code: data.code,
          name: data.name.trim(),
          type: data.type,
          normalBalance: data.normalBalance ?? defaultNormalBalance(data.type),
          parentId,
          isGroup: data.isGroup,
          isActive: true,
          partnerLedger: data.partnerLedger,
        };
        validatePartnerLedger(account.type, account.isGroup, account.partnerLedger);
        company.accounts.push(account);
        return account;
      }, true),

    updateAccount: (id, input) =>
      run(() => {
        const company = writer(['owner', 'chief_accountant']);
        const data = parse(UpdateAccountInput, input);
        const account = company.accounts.find((a) => a.id === id);
        if (!account) fail(404, 'Данс олдсонгүй');
        if (data.parentId !== undefined && data.parentId !== account.parentId) {
          if (data.parentId) {
            const parent = company.accounts.find((a) => a.id === data.parentId);
            if (!parent) fail(400, 'Эцэг данс олдсонгүй');
            if (!parent.isGroup || parent.type !== account.type) fail(400, 'Эцэг данс нь ижил төрлийн бүлэг данс байх ёстой');
            if (parent.id === account.id || descendantIds(company.accounts, account.id).has(parent.id))
              fail(400, 'Дансыг өөрийн дэд данс руу зөөх боломжгүй');
          }
          account.parentId = data.parentId;
        }
        if (data.name !== undefined) account.name = data.name.trim();
        if (data.isActive !== undefined) account.isActive = data.isActive;
        if (data.partnerLedger !== undefined && data.partnerLedger !== account.partnerLedger) {
          validatePartnerLedger(account.type, account.isGroup, data.partnerLedger);
          const used = arapStateOf(company).settlements.some((s) => s.accountId === account.id);
          if (used) fail(409, 'Тулгалттай мөртэй дансны тооцооны тэмдгийг өөрчлөх боломжгүй');
          account.partnerLedger = data.partnerLedger;
        }
        return account;
      }, true),

    /* Iteration 11: ханш (mock: санах ойд, компани тус бүр). Mock журнал валютгүй тул тэгшитгэлийн зөрүү үргэлж алга. */
    listExchangeRates: (q) =>
      run(() => {
        const { company } = tenant();
        return (fxRates.get(company.id) ?? [])
          .filter((r) => (!q?.currency || r.currency === q.currency) && (!q?.from || r.date >= q.from) && (!q?.to || r.date <= q.to))
          .sort((x, y) => (x.date === y.date ? x.currency.localeCompare(y.currency) : x.date < y.date ? 1 : -1));
      }),
    upsertExchangeRates: (input) =>
      run(() => {
        const company = writer(WRITERS);
        const data = parse(UpsertExchangeRatesInput, input);
        const list = fxRates.get(company.id) ?? [];
        const out: ExchangeRate[] = data.rates.map((r) => {
          const existing = list.find((x) => x.currency === r.currency && x.date === data.date);
          if (existing) {
            existing.rate = r.rate;
            return existing;
          }
          const row: ExchangeRate = { id: uid(), currency: r.currency, date: data.date, rate: r.rate, createdAt: nowIso() };
          list.push(row);
          return row;
        });
        fxRates.set(company.id, list);
        return out.sort((x, y) => x.currency.localeCompare(y.currency));
      }, true),
    deleteExchangeRate: (id) =>
      run(() => {
        const company = writer(WRITERS);
        const list = fxRates.get(company.id) ?? [];
        const i = list.findIndex((r) => r.id === id);
        if (i < 0) fail(404, 'Ханш олдсонгүй');
        list.splice(i, 1);
      }, true),
    getEffectiveRate: (currency, date) =>
      run(() => {
        const { company } = tenant();
        const r = (fxRates.get(company.id) ?? [])
          .filter((x) => x.currency === currency && x.date <= date)
          .sort((x, y) => (x.date < y.date ? 1 : -1))[0];
        if (!r) fail(404, `${date}-ний байдлаар ${currency}-ийн ханш бүртгэгдээгүй байна`);
        return { currency, date, rate: r.rate, rateDate: r.date };
      }),
    getFxRevaluation: (periodId) =>
      run(() => {
        const { company } = tenant();
        const p = company.periods.find((x) => x.id === periodId);
        if (!p) fail(404, 'Тайлант үе олдсонгүй');
        return {
          periodId,
          date: p.endDate,
          lines: [],
          missingRates: [],
          totalGain: '0.00',
          totalLoss: '0.00',
          postedEntryId: null,
          postedEntryNumber: null,
          gainAccountId: company.accounts.find((x) => x.code === '6301')?.id ?? null,
          lossAccountId: company.accounts.find((x) => x.code === '8301')?.id ?? null,
        };
      }),
    postFxRevaluation: () =>
      run(() => {
        writer(WRITERS);
        return fail(400, 'Тэгшитгэх зөрүү алга');
      }),
    cancelFxRevaluation: () =>
      run(() => {
        writer(WRITERS);
        return fail(404, 'Ханшийн тэгшитгэлийн бичилт олдсонгүй');
      }),

    /* Iteration 11b: хаалт (mock: шалгах жагсаалт нь зөвхөн журналын ноорог; жилийн хаалт дэмжигдээгүй) */
    getPeriodCloseChecklist: (periodId) =>
      run(() => {
        const { company } = tenant();
        const p = company.periods.find((x) => x.id === periodId);
        if (!p) fail(404, 'Тайлант үе олдсонгүй');
        const drafts = company.entries.filter((e) => e.status === 'draft' && e.date >= p.startDate && e.date <= p.endDate).length;
        const ok = (key: CloseCheckItem['key'], label: string, link: string): CloseCheckItem => ({ key, label, status: 'ok', count: 0, detail: 'Шалгах зүйл алга', link });
        const items: CloseCheckItem[] = [
          { key: 'draft_journal', label: 'Журналын ноорог бичилт', status: drafts ? 'warning' : 'ok', count: drafts, detail: drafts ? `${drafts} ноорог батлагдаагүй` : 'Ноорог алга', link: '/journal' },
          ok('draft_cash', 'Мөнгөн баримтын ноорог', '/treasury/documents'),
          ok('fx_revaluation', 'Ханшийн тэгшитгэл', '/fx-revaluation'),
        ];
        return { periodId, year: p.year, month: p.month, startDate: p.startDate, endDate: p.endDate, status: p.status, items, warnings: drafts ? 1 : 0 };
      }),
    getYearEndClose: () => run(() => fail(400, 'Жилийн хаалт туршилтын горимд дэмжигдээгүй')),
    yearEndClose: () => run(() => fail(400, 'Жилийн хаалт туршилтын горимд дэмжигдээгүй')),
    cancelYearEndClose: () => run(() => fail(400, 'Жилийн хаалт туршилтын горимд дэмжигдээгүй')),

    /* Periods */
    listPeriods: (year) =>
      run(() => {
        const { company } = tenant();
        return company.periods.filter((p) => p.year === year).sort((a, b) => a.month - b.month);
      }),

    closePeriod: (id) =>
      run(() => {
        const company = writer(['owner', 'chief_accountant']);
        const p = company.periods.find((x) => x.id === id);
        if (!p) fail(404, 'Тайлант үе олдсонгүй');
        if (p.status === 'closed') fail(409, 'Тайлант үе аль хэдийн хаагдсан байна');
        p.status = 'closed';
        return p;
      }, true),

    reopenPeriod: (id) =>
      run(() => {
        const company = writer(['owner']);
        const p = company.periods.find((x) => x.id === id);
        if (!p) fail(404, 'Тайлант үе олдсонгүй');
        if (p.status === 'open') fail(409, 'Тайлант үе нээлттэй байна');
        p.status = 'open';
        return p;
      }, true),

    createFiscalYear: (input) =>
      run(() => {
        const company = writer(['owner', 'chief_accountant']);
        const data = parse(CreateFiscalYearInput, input);
        const periods = periodsForFiscalYear(data.year, company.fiscalYearStartMonth);
        const exists = periods.some((n) => company.periods.some((p) => p.year === n.year && p.month === n.month));
        if (exists) fail(409, `${data.year} оны тайлант үе аль хэдийн үүссэн байна`);
        company.periods.push(...periods);
        return periods;
      }, true),

    /* Journal entries */
    listJournalEntries: (q) =>
      run(() => {
        const { company } = tenant();
        const filtered = company.entries
          .filter((e) => (!q.from || e.date >= q.from) && (!q.to || e.date <= q.to) && (!q.status || e.status === q.status))
          .sort((a, b) =>
            a.date !== b.date ? (a.date < b.date ? 1 : -1) : b.createdAt.localeCompare(a.createdAt) || (b.postSeq ?? 0) - (a.postSeq ?? 0),
          );
        const page = paginate(filtered, q.page, q.pageSize);
        return { ...page, items: page.items.map(summaryOf) };
      }),

    createJournalEntry: (input) =>
      run(() => {
        const company = writer(WRITERS);
        return hydrate(company, createEntry(company, input));
      }, true),

    getJournalEntry: (id) =>
      run(() => {
        const { company } = tenant();
        return hydrate(company, findEntry(company, id));
      }),

    updateJournalEntry: (id, input) =>
      run(() => {
        const company = writer(WRITERS);
        const e = findEntry(company, id);
        if (e.status !== 'draft') fail(409, 'Зөвхөн ноорог бичилтийг засах боломжтой');
        e.lines = buildLines(company, input);
        e.date = input.date;
        e.description = input.description.trim();
        e.reference = input.reference?.trim() || null;
        return hydrate(company, e);
      }, true),

    deleteJournalEntry: (id) =>
      run(() => {
        const company = writer(WRITERS);
        const e = findEntry(company, id);
        if (e.status !== 'draft') fail(409, 'Зөвхөн ноорог бичилтийг устгах боломжтой');
        company.entries = company.entries.filter((x) => x.id !== id);
      }, true),

    postJournalEntry: (id) =>
      run(() => {
        const company = writer(WRITERS);
        return hydrate(company, postEntry(company, id));
      }, true),

    reverseJournalEntry: (id, input) =>
      run(() => {
        const company = writer(WRITERS);
        const e = findEntry(company, id);
        if (e.source === 'treasury')
          fail(409, 'Касс, харилцахын бичилтийг мөнгөн баримт эсвэл кассын дэвтрээс (шилжүүлэг) буцаана уу');
        if (e.source === 'inventory') fail(409, 'Бараа материалын бичилтийг баримтыг цуцлах замаар буцаана уу');
        if (e.source === 'fixed_assets') fail(409, 'Үндсэн хөрөнгийн бичилтийг хөрөнгө, элэгдлийн хуудаснаас буцаана уу');
        if (e.source === 'opening') fail(409, 'Эхний үлдэгдлийн бичилтийг «Эхний үлдэгдэл» хуудаснаас өөрчилнө үү');
        return hydrate(company, reverseEntry(company, id, input));
      }, true),

    /* Давтагдах журналын бичилт */
    listRecurringEntries: (includeInactive) =>
      run(() => {
        const { company } = tenant();
        return recurringOf(company)
          .filter((r) => includeInactive || r.isActive)
          .map((r) => {
            const { generated: _g, ...rest } = hydrateRecurring(company, r);
            return rest;
          })
          .sort((a, b) => a.name.localeCompare(b.name, 'mn'));
      }),
    createRecurringEntry: (input) =>
      run(() => {
        const company = writer(WRITERS);
        const data = validateRecurring(company, input);
        const r: StoredRecurring = { ...data, id: uid(), createdAt: nowIso(), generated: [] };
        recurringOf(company).push(r);
        const { generated: _g, ...rest } = hydrateRecurring(company, r);
        return rest;
      }, true),
    getRecurringEntry: (id) =>
      run(() => {
        const { company } = tenant();
        const r = recurringOf(company).find((x) => x.id === id);
        if (!r) fail(404, 'Давтагдах бичилт олдсонгүй');
        return hydrateRecurring(company, r);
      }),
    updateRecurringEntry: (id, input) =>
      run(() => {
        const company = writer(WRITERS);
        const r = recurringOf(company).find((x) => x.id === id);
        if (!r) fail(404, 'Давтагдах бичилт олдсонгүй');
        Object.assign(r, validateRecurring(company, input));
        const { generated: _g, ...rest } = hydrateRecurring(company, r);
        return rest;
      }, true),
    deleteRecurringEntry: (id) =>
      run(() => {
        const company = writer(WRITERS);
        const r = recurringOf(company).find((x) => x.id === id);
        if (!r) fail(404, 'Давтагдах бичилт олдсонгүй');
        if (r.generated.length > 0) fail(409, 'Бичилт үүсгэсэн загварыг устгах боломжгүй. Идэвхгүй болгоно уу.');
        company.recurring = recurringOf(company).filter((x) => x.id !== id);
      }, true),
    listRecurringDue: (asOf) =>
      run(() => dueRecurringIn(tenant().company, asOf ?? toIso(clock()))),
    generateRecurringEntries: (input) =>
      run(() => generateRecurringIn(writer(WRITERS), input, nowIso()), true),

    /* Reports */
    getTrialBalance: ({ from, to }) =>
      run(() => {
        const { company } = tenant();
        checkRange(from, to);
        return computeTrialBalance(company.accounts, ledgerLines(company), from, to);
      }),

    getGeneralLedger: ({ accountId, from, to }) =>
      run(() => {
        const { company } = tenant();
        checkRange(from, to);
        const account = company.accounts.find((a) => a.id === accountId);
        if (!account) fail(404, 'Данс олдсонгүй');
        const ids = account.isGroup ? descendantIds(company.accounts, account.id) : new Set([account.id]);
        return computeGeneralLedger(account, ids, ledgerLines(company), from, to);
      }),

    getPartnerBalances: ({ from, to, accountId, partnerId }) =>
      run(() => {
        const { company } = tenant();
        checkRange(from, to);
        return computePartnerBalances(company.accounts, company.partners, ledgerLines(company), {
          from,
          to,
          accountId: accountId || undefined,
          partnerId: partnerId || undefined,
        });
      }),

    /* Банкны хуулга */
    getImportProfile: (id) =>
      run(() => {
        const c = tenant().company;
        findCashAccount(c, id);
        return bankStateOf(c).profiles[id] ?? null;
      }),
    saveImportProfile: (id, profile) =>
      run(() => {
        const c = writer(TREASURY_WRITERS);
        findCashAccount(c, id);
        const p = parse(BankStatementImportProfile, profile);
        bankStateOf(c).profiles[id] = p;
        return p;
      }, true),
    importData: (kind, body, dryRun) =>
      run(() => importDataIn(writer(kind === 'opening_balances' ? ['owner', 'chief_accountant'] : WRITERS), kind, body, dryRun), true),
    importBankStatement: (input) => run(() => importBankStatementIn(writer(TREASURY_WRITERS), input), true),
    listBankStatementImports: (id) => run(() => bankStateOf(tenant().company).imports.filter((i) => i.cashBankAccountId === id)),
    listBankStatementLines: (q) =>
      run(() => {
        const { company } = tenant();
        const data = parse(BankStatementLineQuery, q);
        const s = data.search?.toLowerCase();
        const filtered = bankStateOf(company)
          .lines.filter(
            (l) =>
              l.cashBankAccountId === data.cashBankAccountId &&
              (!data.status || l.status === data.status) &&
              (!data.from || l.date >= data.from) &&
              (!data.to || l.date <= data.to) &&
              (!s || `${l.description} ${l.counterpartyName ?? ''} ${l.reference ?? ''} ${l.counterpartyAccount ?? ''}`.toLowerCase().includes(s)),
          )
          .sort((a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : 0));
        const page = paginate(filtered, data.page, data.pageSize);
        const ctx = bankSuggestionCtx(company, toIso(clock()));
        return { ...page, items: page.items.map((l) => hydrateBankLine(company, l, ctx)) };
      }),
    postBankStatementLine: (id, input) =>
      run(() => {
        const c = writer(TREASURY_WRITERS);
        return hydrateBankLine(c, postBankLineIn(c, id, input, toIso(clock())), null);
      }, true),
    ignoreBankStatementLine: (id) =>
      run(() => {
        const c = writer(TREASURY_WRITERS);
        const l = findBankLine(c, id);
        if (l.status !== 'new') fail(409, 'Зөвхөн «Шинэ» мөрийг алгасна');
        l.status = 'ignored';
        return hydrateBankLine(c, l, null);
      }, true),
    restoreBankStatementLine: (id) =>
      run(() => {
        const c = writer(TREASURY_WRITERS);
        const l = findBankLine(c, id);
        if (l.status === 'new') fail(409, 'Мөр аль хэдийн «Шинэ» төлөвтэй');
        if (l.status === 'posted') {
          const doc = c.cashDocs.find((d) => d.id === l.cashDocumentId);
          if (doc && doc.status !== 'cancelled') fail(409, 'Мөнгөн баримтыг эхлээд цуцлах шаардлагатай');
          l.cashDocumentId = null;
        }
        l.status = 'new';
        return hydrateBankLine(c, l, bankSuggestionCtx(c, toIso(clock())));
      }, true),
    postSuggestedBankLines: (ids) => run(() => postSuggestedBankLinesIn(writer(TREASURY_WRITERS), ids, toIso(clock())), true),
    listBankRules: () => {
      return run(() => {
        const c = tenant().company;
        return bankStateOf(c)
          .rules.slice()
          .sort((a, b) => a.priority - b.priority)
          .map((r) => hydrateBankRule(c, r));
      });
    },
    createBankRule: (input) =>
      run(() => {
        const c = writer(TREASURY_WRITERS);
        return hydrateBankRule(c, saveBankRuleIn(c, null, input));
      }, true),
    updateBankRule: (id, input) =>
      run(() => {
        const c = writer(TREASURY_WRITERS);
        return hydrateBankRule(c, saveBankRuleIn(c, id, input));
      }, true),
    deleteBankRule: (id) =>
      run(() => {
        const c = writer(TREASURY_WRITERS);
        const st = bankStateOf(c);
        if (!st.rules.some((r) => r.id === id)) fail(404, 'Дүрэм олдсонгүй');
        st.rules = st.rules.filter((r) => r.id !== id);
      }, true),

    /* Partners */
    listPartners: (q) =>
      run(() => {
        const { company } = tenant();
        const s = q.search?.trim().toLowerCase();
        const filtered = company.partners
          .filter(
            (p) =>
              (!s ||
                p.name.toLowerCase().includes(s) ||
                p.code.toLowerCase().includes(s) ||
                (p.registrationNumber ?? '').toLowerCase().includes(s)) &&
              (!q.type || p.type === q.type) &&
              (!q.role || (q.role === 'customer' ? p.isCustomer : p.isSupplier)) &&
              (!q.isActive || p.isActive === (q.isActive === 'true')),
          )
          .sort((a, b) => a.code.localeCompare(b.code));
        return paginate(filtered, q.page, q.pageSize);
      }),

    createPartner: (input) => run(() => createPartnerIn(writer(TREASURY_WRITERS), input), true),

    getPartner: (id) => run(() => findPartner(tenant().company, id)),

    updatePartner: (id, input) =>
      run(() => {
        const company = writer(TREASURY_WRITERS);
        const data = parse(UpdatePartnerInput, input);
        const p = findPartner(company, id);
        const type = data.type ?? p.type;
        const regNo = data.registrationNumber !== undefined ? data.registrationNumber || null : p.registrationNumber;
        if (regNo && !(type === 'organization' ? ORG_REGNO_REGEX : PERSON_REGNO_REGEX).test(regNo)) fail(400, REGNO_MESSAGE);
        assertUniqueRegNo(company, regNo, p.id);
        p.type = type;
        p.registrationNumber = regNo;
        if (data.name !== undefined) p.name = data.name;
        if (data.bankAccounts !== undefined) p.bankAccounts = [...new Set(data.bankAccounts)];
        if (data.isVatPayer !== undefined) p.isVatPayer = data.isVatPayer;
        if (data.isCustomer !== undefined) p.isCustomer = data.isCustomer;
        if (data.isSupplier !== undefined) p.isSupplier = data.isSupplier;
        if (data.phone !== undefined) p.phone = data.phone?.trim() || null;
        if (data.email !== undefined) p.email = data.email?.trim() || null;
        if (data.address !== undefined) p.address = data.address?.trim() || null;
        if (data.note !== undefined) p.note = data.note?.trim() || null;
        if (data.isActive !== undefined) p.isActive = data.isActive;
        return p;
      }, true),

    lookupRegistry: (regNo) =>
      run(() => {
        tenant();
        const r = regNo.trim().toUpperCase();
        if (!ORG_REGNO_REGEX.test(r) && !PERSON_REGNO_REGEX.test(r)) fail(400, REGNO_MESSAGE);
        const hit = REGISTRY_SEED[r];
        return hit
          ? { found: true, registrationNumber: r, name: hit.name, isVatPayer: hit.isVatPayer, isCityTaxPayer: hit.isCityTaxPayer }
          : { found: false, registrationNumber: r, name: null, isVatPayer: null, isCityTaxPayer: null };
      }),

    /* Treasury: accounts */
    listCashBankAccounts: () =>
      run(() => {
        const { company } = tenant();
        const lines = ledgerLines(company);
        return company.cashAccounts
          .map((a) => hydrateCashAccount(company, a, lines))
          .sort((a, b) => (a.kind !== b.kind ? (a.kind === 'cash' ? -1 : 1) : a.accountCode.localeCompare(b.accountCode)));
      }),

    createCashBankAccount: (input) =>
      run(() => {
        const company = writer(TREASURY_WRITERS);
        return hydrateCashAccount(company, createCashAccountIn(company, input));
      }, true),

    updateCashBankAccount: (id, input) =>
      run(() => {
        const company = writer(TREASURY_WRITERS);
        const data = parse(UpdateCashBankAccountInput, input);
        const a = findCashAccount(company, id);
        if (data.name !== undefined) a.name = data.name;
        if (a.kind === 'bank') {
          if (data.bankName !== undefined) a.bankName = data.bankName?.trim() || null;
          if (data.bankAccountNumber !== undefined) a.bankAccountNumber = data.bankAccountNumber?.trim() || null;
        }
        if (data.isActive !== undefined) a.isActive = data.isActive;
        return hydrateCashAccount(company, a);
      }, true),

    getCashBook: (id, { from, to }) =>
      run(() => {
        const { company } = tenant();
        checkRange(from, to);
        const acc = findCashAccount(company, id);
        return computeCashBook(hydrateCashAccount(company, acc), cashBookSource(company), from, to);
      }),

    /* Treasury: templates */
    listTransactionTemplates: () =>
      run(() => {
        const { company } = tenant();
        return company.templates
          .map((t) => hydrateTemplate(company, t))
          .sort((a, b) => (a.direction !== b.direction ? (a.direction === 'receipt' ? -1 : 1) : a.code.localeCompare(b.code)));
      }),

    createTransactionTemplate: (input) =>
      run(() => {
        const company = writer(TREASURY_WRITERS);
        const data = parse(CreateTransactionTemplateInput, input);
        if (company.templates.some((t) => t.code === data.code)) fail(409, `${data.code} кодтой загвар бүртгэлтэй байна`);
        assertCounterAccount(company, data.counterAccountId);
        const t: StoredTemplate = {
          id: uid(),
          code: data.code,
          name: data.name,
          direction: data.direction,
          counterAccountId: data.counterAccountId,
          requiresPartner: data.requiresPartner,
          isActive: true,
        };
        company.templates.push(t);
        return hydrateTemplate(company, t);
      }, true),

    updateTransactionTemplate: (id, input) =>
      run(() => {
        const company = writer(TREASURY_WRITERS);
        const data = parse(UpdateTransactionTemplateInput, input);
        const t = company.templates.find((x) => x.id === id);
        if (!t) fail(404, 'Гүйлгээний загвар олдсонгүй');
        if (data.counterAccountId !== undefined) {
          assertCounterAccount(company, data.counterAccountId);
          t.counterAccountId = data.counterAccountId;
        }
        if (data.name !== undefined) t.name = data.name;
        if (data.requiresPartner !== undefined) t.requiresPartner = data.requiresPartner;
        if (data.isActive !== undefined) t.isActive = data.isActive;
        return hydrateTemplate(company, t);
      }, true),

    /* Treasury: documents */
    listCashDocuments: (q) =>
      run(() => {
        const { company } = tenant();
        const filtered = company.cashDocs
          .filter(
            (d) =>
              (!q.cashBankAccountId || d.cashBankAccountId === q.cashBankAccountId) &&
              (!q.type || d.type === q.type) &&
              (!q.status || d.status === q.status) &&
              (!q.from || d.date >= q.from) &&
              (!q.to || d.date <= q.to),
          )
          .sort((a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : b.createdAt.localeCompare(a.createdAt)));
        const page = paginate(filtered, q.page, q.pageSize);
        return { ...page, items: page.items.map((d) => hydrateCashDoc(company, d)) };
      }),

    createCashDocument: (input) =>
      run(() => {
        const company = writer(TREASURY_WRITERS);
        return hydrateCashDoc(company, createCashDocIn(company, input));
      }, true),

    getCashDocument: (id) =>
      run(() => {
        const { company } = tenant();
        return hydrateCashDoc(company, findCashDoc(company, id));
      }),

    updateCashDocument: (id, input) =>
      run(() => {
        const company = writer(TREASURY_WRITERS);
        const doc = findCashDoc(company, id);
        if (doc.status !== 'draft') fail(409, 'Зөвхөн ноорог баримтыг засах боломжтой');
        const fields = cashDocFields(input);
        validateCashDoc(company, fields);
        Object.assign(doc, fields);
        return hydrateCashDoc(company, doc);
      }, true),

    deleteCashDocument: (id) =>
      run(() => {
        const company = writer(TREASURY_WRITERS);
        const doc = findCashDoc(company, id);
        if (doc.status !== 'draft') fail(409, 'Зөвхөн ноорог баримтыг устгах боломжтой');
        company.cashDocs = company.cashDocs.filter((d) => d.id !== id);
      }, true),

    postCashDocument: (id) =>
      run(() => {
        const company = writer(TREASURY_WRITERS);
        return hydrateCashDoc(company, postCashDocIn(company, id));
      }, true),

    cancelCashDocument: (id, input) =>
      run(() => {
        const company = writer(TREASURY_WRITERS);
        return hydrateCashDoc(company, cancelCashDocIn(company, id, input));
      }, true),

    /* Treasury: transfers */
    createTransfer: (input) =>
      run(() => {
        const company = writer(TREASURY_WRITERS);
        return hydrate(company, createTransferIn(company, input));
      }, true),

    reverseTransfer: (entryId, input) =>
      run(() => {
        const company = writer(TREASURY_WRITERS);
        return hydrate(company, reverseTransferIn(company, entryId, input));
      }, true),

    /* Billing */
    listBillingPlans: () =>
      run(() => {
        currentUser();
        return MOCK_PLANS;
      }),

    getSubscription: () => run(() => refreshSubscription(tenant().company, clock()), true),

    checkout: (input) =>
      run(() => {
        const company = member(['owner']);
        const data = parse(CheckoutInput, input);
        const plan = findPlan(data.planCode);
        if (!plan) fail(404, 'Багц олдсонгүй');
        const now = clock();
        const amount = planPrice(plan, data.period);
        for (const inv of company.billingInvoices)
          if (inv.status === 'pending' && inv.expiresAt && new Date(inv.expiresAt) <= now) inv.status = 'expired';
        const existing = company.billingInvoices.find(
          (i) => i.status === 'pending' && i.planCode === plan.code && i.period === data.period && i.amount === amount,
        );
        if (existing) return existing;
        const year = String(now.getUTCFullYear());
        const seq = (db.billingSeq[year] ?? 0) + 1;
        db.billingSeq[year] = seq;
        const id = uid();
        const qrText = `0002010102121531MOCKQPAY${id.replaceAll('-', '').slice(0, 16)}5303496540${amount}`;
        const invoice: BillingInvoiceDetail = {
          id,
          number: formatBillingInvoiceNumber(year, seq),
          planCode: plan.code,
          planName: plan.name,
          period: data.period,
          amount,
          status: 'pending',
          createdAt: now.toISOString(),
          expiresAt: new Date(now.getTime() + INVOICE_TTL_MS).toISOString(),
          paidAt: null,
          ebarimt: null,
          qrText,
          qrImage: fakeQrImageBase64(id),
          paymentUrl: null,
          deeplinks: fakeDeeplinks(qrText),
        };
        company.billingInvoices.unshift(invoice);
        return invoice;
      }, true),

    /* Platform admin */
    adminOverview: () => run(() => adminLogic.adminOverview(adminCtx())),
    adminListCompanies: (q) => run(() => adminLogic.adminListCompanies(adminCtx(), q)),
    adminGetCompany: (id) => run(() => adminLogic.adminCompanyDetail(adminCtx(), id)),
    adminExtend: (id, input) => run(() => adminLogic.adminExtend(adminCtx(), id, input), true),
    adminChangePlan: (id, input) => run(() => adminLogic.adminChangePlan(adminCtx(), id, input), true),
    adminManualPayment: (id, input) => run(() => adminLogic.adminManualPayment(adminCtx(), id, input), true),
    adminListUsers: (q) => run(() => adminLogic.adminListUsers(adminCtx(), q)),
    adminDeactivateUser: (id) => run(() => adminLogic.adminSetUserActive(adminCtx(), id, false), true),
    adminActivateUser: (id) => run(() => adminLogic.adminSetUserActive(adminCtx(), id, true), true),
    adminResetMfa: (id) => run(() => adminLogic.adminResetMfa(adminCtx(), id), true),

    listBillingInvoices: () =>
      run(() => member(['owner', 'chief_accountant']).billingInvoices.slice(0, 100).map(toBillingInvoice)),

    getBillingInvoiceStatus: (id) =>
      run(() => {
        const company = member(['owner', 'chief_accountant']);
        const inv = company.billingInvoices.find((i) => i.id === id);
        if (!inv) fail(404, 'Нэхэмжлэх олдсонгүй');
        checkInvoice(company, inv, clock(), payDelayMs);
        return inv;
      }, true),

    /* Statements */
    getFinancialPosition: (q) =>
      run(() => {
        const { company } = tenant();
        const { date } = parse(FinancialPositionQuery, q);
        return computeFinancialPosition({
          accounts: company.accounts,
          lines: ledgerLines(company),
          mapping: resolveMapping(company.accounts, company.statementLines),
          date,
          comparativeDate: previousFiscalYearEnd(date, company.fiscalYearStartMonth),
        });
      }),

    getCashFlow: () => run(() => fail(400, 'Мөнгөн гүйлгээний тайлан туршилтын горимд дэмжигдээгүй')),
    getEquityChanges: () => run(() => fail(400, 'Өмчийн өөрчлөлтийн тайлан туршилтын горимд дэмжигдээгүй')),
    getIncomeStatement: (q) =>
      run(() => {
        const { company } = tenant();
        const { from, to } = parse(IncomeStatementQuery, q);
        checkRange(from, to);
        const comp = comparativeRange(from, to);
        return computeIncomeStatement({
          accounts: company.accounts,
          lines: ledgerLines(company),
          mapping: resolveMapping(company.accounts, company.statementLines),
          from,
          to,
          comparativeFrom: comp.from,
          comparativeTo: comp.to,
        });
      }),

    getAccountMapping: () => run(() => accountMappingOf(tenant().company)),

    updateAccountMapping: (accountId, input) =>
      run(() => {
        const company = writer(['owner', 'chief_accountant']);
        const { lineCode } = parse(UpdateAccountMappingInput, input);
        const account = company.accounts.find((a) => a.id === accountId);
        if (!account) fail(404, 'Данс олдсонгүй');
        if (lineCode) {
          const line = LINE_BY_CODE.get(lineCode);
          if (!line || line.kind !== 'line') fail(400, `${lineCode} мөр олдсонгүй эсвэл данс холбох боломжгүй мөр байна`);
          if (!sectionAccepts(line.section, account.type))
            fail(400, `«${line.ref} ${line.name}» мөр ${AccountTypeLabel[account.type].toLowerCase()}ийн дансанд тохирохгүй`);
          company.statementLines[account.id] = lineCode;
        } else {
          delete company.statementLines[account.id];
        }
        const resolved = resolveMapping(company.accounts, company.statementLines);
        return mappingRowOf(account, company.statementLines[account.id] ?? null, resolved.get(account.id));
      }, true),

    getOpeningBalances: () => run(() => openingBalancesOf(tenant().company)),

    saveOpeningBalances: (input) =>
      run(() => saveOpeningBalancesIn(writer(['owner', 'chief_accountant']), input), true),

    /* Invoicing: тохиргоо */
    getInvoicingSettings: () => run(() => hydrateSettings(tenant().company), true),

    updateInvoicingSettings: (input) =>
      run(() => saveInvoicingSettingsIn(writer(['owner', 'chief_accountant']), input), true),

    listTaxRates: (code) => run(() => MOCK_TAX_RATES.filter((r) => !code || r.code === code)),

    /* Invoicing: нэхэмжлэх */
    listInvoices: (kind, q) =>
      run(() => {
        const { company } = tenant();
        const search = q.search?.trim().toLowerCase();
        const items = invState(company)
          .invoices.filter((i) => i.kind === kind)
          .map((i) => summarizeInvoice(company, i))
          .filter(
            (s) =>
              (!q.partnerId || s.partnerId === q.partnerId) &&
              (!q.status || s.status === q.status) &&
              (!q.paymentStatus || (s.status === 'posted' && s.paymentStatus === q.paymentStatus)) &&
              (!q.from || s.date >= q.from) &&
              (!q.to || s.date <= q.to) &&
              (!search || [s.number, s.reference, s.supplierInvoiceNumber, s.partnerName].some((v) => v?.toLowerCase().includes(search))),
          )
          .sort((a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : b.createdAt.localeCompare(a.createdAt)));
        return paginate(items, q.page, q.pageSize);
      }),

    createInvoice: (kind, input) =>
      run(() => {
        const company = writer(WRITERS);
        return hydrateInvoice(company, createInvoiceIn(company, kind, input));
      }, true),

    getInvoice: (kind, id) =>
      run(() => {
        const { company } = tenant();
        return hydrateInvoice(company, findInvoice(company, kind, id));
      }),

    updateInvoice: (kind, id, input) =>
      run(() => {
        const company = writer(WRITERS);
        const inv = findInvoice(company, kind, id);
        if (inv.status !== 'draft') fail(409, 'Зөвхөн ноорог нэхэмжлэхийг засах боломжтой');
        Object.assign(inv, invoiceFields(company, kind, input));
        return hydrateInvoice(company, inv);
      }, true),

    deleteInvoice: (kind, id) =>
      run(() => {
        const company = writer(WRITERS);
        const inv = findInvoice(company, kind, id);
        if (inv.status !== 'draft') fail(409, 'Зөвхөн ноорог нэхэмжлэхийг устгах боломжтой');
        const st = invState(company);
        st.invoices = st.invoices.filter((i) => i.id !== id);
      }, true),

    postInvoice: (kind, id) =>
      run(() => {
        const company = writer(WRITERS);
        return hydrateInvoice(company, postInvoiceIn(company, kind, id));
      }, true),

    cancelInvoice: (kind, id, input) =>
      run(() => {
        const company = writer(WRITERS);
        return hydrateInvoice(company, cancelInvoiceIn(company, kind, id, input));
      }, true),

    /* Invoicing: төлбөрийн тулгалт */
    listAllocations: (q) =>
      run(() => {
        const { company } = tenant();
        if (!q.invoiceId && !q.cashDocumentId) fail(400, 'invoiceId эсвэл cashDocumentId заавал');
        return invState(company)
          .allocations.filter((a) => (!q.invoiceId || a.invoiceId === q.invoiceId) && (!q.cashDocumentId || a.cashDocumentId === q.cashDocumentId))
          .map((a) => hydrateAllocation(company, a));
      }),

    createAllocation: (input) =>
      run(() => {
        const company = writer(WRITERS);
        return hydrateAllocation(company, createAllocationIn(company, input));
      }, true),

    deleteAllocation: (id) =>
      run(() => {
        const company = writer(WRITERS);
        const st = invState(company);
        if (!st.allocations.some((a) => a.id === id)) fail(404, 'Тулгалт олдсонгүй');
        st.allocations = st.allocations.filter((a) => a.id !== id);
      }, true),

    listUnallocatedPayments: (q) => run(() => unallocatedPaymentsIn(tenant().company, q.partnerId, q.kind)),

    getDashboard: (date) =>
      run(() => {
        const { company: c } = tenant();
        return dashboardFor(c, date ?? toIso(clock()));
      }),

    getCompaniesOverview: (date) =>
      run(() => {
        const user = currentUser();
        const d = date ?? toIso(clock());
        const now = clock();
        const rows = db.companies
          .filter((c) => c.members.some((m) => m.userId === user.id))
          .sort((a, b) => a.name.localeCompare(b.name, 'mn'))
          .slice(0, PRACTICE_MAX_COMPANIES)
          .map((c) => {
            const info = refreshSubscription(c, now);
            const subscription = info.subscription
              ? { status: info.subscription.status, planName: info.subscription.plan.name, daysLeft: info.daysLeft }
              : null;
            try {
              const dash = dashboardFor(c, d);
              const closed = c.periods.filter((p) => p.status === 'closed').sort((a, b) => b.endDate.localeCompare(a.endDate))[0];
              return {
                company: summaryFor(c, user.id),
                subscription,
                metrics: {
                  cash: dash.cash.total,
                  receivable: dash.receivable,
                  payable: dash.payable,
                  monthProfit: dash.pnl.month.profit,
                  tasks: dash.tasks,
                  lastClosedPeriod: closed ? { year: closed.year, month: closed.month } : null,
                },
                error: null,
              };
            } catch (e) {
              return { company: summaryFor(c, user.id), subscription, metrics: null, error: e instanceof Error ? e.message : 'Тооцоолоход алдаа гарлаа' };
            }
          });
        return { date: d, rows, truncated: db.companies.filter((c) => c.members.some((m) => m.userId === user.id)).length > PRACTICE_MAX_COMPANIES };
      }),

    /* Авлага / өглөг */
    getArapSummary: (date) =>
      run(() => {
        const { company } = tenant();
        const d = date ?? toIso(clock());
        return buildSummary(arapItemsIn(company, d), d, arapUnassigned(company));
      }),
    listOpenItems: (q) =>
      run(() => {
        const { company } = tenant();
        const data = parse(OpenItemQuery, q);
        return queryOpenItems(arapItemsIn(company, toIso(clock())), data);
      }),
    getOpenItem: (lineId) => run(() => arapDetailIn(tenant().company, lineId, toIso(clock()))),
    listSettlementCandidates: (lineId) => run(() => arapCandidatesIn(tenant().company, lineId, toIso(clock()))),
    createSettlement: (input) =>
      run(() => {
        const company = writer(WRITERS);
        return createSettlementIn(company, parse(CreateSettlementInput, input), 'manual', toIso(clock()));
      }, true),
    autoSettle: (input) => run(() => autoSettleIn(writer(WRITERS), input, toIso(clock())), true),
    deleteSettlement: (id) =>
      run(() => {
        const st = arapStateOf(writer(WRITERS));
        const s = st.settlements.find((x) => x.id === id);
        if (!s) fail(404, 'Тулгалт олдсонгүй');
        if (s.kind === 'reversal') fail(409, 'Сторногийн тулгалтыг устгах боломжгүй');
        st.settlements = st.settlements.filter((x) => x.id !== id);
      }, true),

    /* Invoicing: тайлан */
    getAgingReport: (q) => run(() => agingIn(tenant().company, q)),
    getStatementOfAccount: (q) => run(() => statementIn(tenant().company, q)),
    getVatRegister: (q) => run(() => vatRegisterIn(tenant().company, q)),

    /* e-barimt */
    getEbarimtSettings: () => run(() => ebSettingsOf(tenant().company)),

    updateEbarimtSettings: (input) =>
      run(() => {
        const company = writer(['owner', 'chief_accountant']);
        const data = parse(EbarimtSettingsInput, input);
        ebState(company).settings = { ...data, updatedAt: nowIso() };
        return ebSettingsOf(company);
      }, true),

    listReceipts: (q) =>
      run(() => {
        const { company } = tenant();
        const search = q.search?.trim().toLowerCase();
        const items = ebState(company).receipts.filter(
          (r) =>
            (!q.status || r.status === q.status) &&
            (!q.type || r.type === q.type) &&
            (!q.sourceId || r.sourceId === q.sourceId) &&
            (!q.from || r.createdAt.slice(0, 10) >= q.from) &&
            (!q.to || r.createdAt.slice(0, 10) <= q.to) &&
            (!search || [r.ddtd, r.sourceNumber, r.customerTin].some((v) => v?.toLowerCase().includes(search))),
        );
        return paginate(items, q.page, q.pageSize);
      }),

    getReceipt: (id) => run(() => findReceipt(tenant().company, id)),

    issueReceipt: (input) => run(() => issueReceiptIn(writer(WRITERS), input), true),

    returnReceipt: (id) => run(() => returnReceiptIn(writer(WRITERS), id), true),

    retryReceipt: (id) => run(() => retryReceiptIn(writer(WRITERS), id), true),

    getEbarimtStatus: () =>
      run(() => {
        const s = ebSettingsOf(tenant().company);
        if (!s.enabled || /fail/i.test(s.posApiBaseUrl)) fail(502, `PosAPI-д холбогдож чадсангүй (${s.posApiBaseUrl})`);
        const last = ebState(tenant().company).receipts.find((r) => r.issuedAt);
        return { operatorName: 'Mock оператор', operatorTin: s.merchantTin, lastSentDate: last?.issuedAt ?? null, leftLotteries: 1000 };
      }),

    sendEbarimtData: () =>
      run(() => {
        const company = writer(WRITERS);
        const s = ebSettingsOf(company);
        if (!s.enabled || /fail/i.test(s.posApiBaseUrl)) fail(502, `PosAPI-д холбогдож чадсангүй (${s.posApiBaseUrl})`);
        return { success: true, message: 'Өгөгдөл илгээгдлээ' };
      }),

    /* Fixed assets (Үндсэн хөрөнгө) */
    getFixedAssetSettings: () => run(() => hydrateFaSettings(tenant().company), true),
    updateFixedAssetSettings: (input) => run(() => saveFaSettingsIn(writer(['owner', 'chief_accountant']), input), true),
    listAssetCategories: (includeInactive) =>
      run(() => {
        const c = tenant().company;
        return faState(c)
          .categories.filter((x) => includeInactive || x.isActive)
          .sort((a, b) => a.code.localeCompare(b.code))
          .map((x) => hydrateFaCategory(c, x));
      }, true),
    createAssetCategory: (input) => run(() => saveFaCategoryIn(writer(['owner', 'chief_accountant']), null, input), true),
    updateAssetCategory: (id, input) => run(() => saveFaCategoryIn(writer(['owner', 'chief_accountant']), id, input), true),
    listAssets: (q) => run(() => listFaAssetsIn(tenant().company, q), true),
    createAsset: (input) =>
      run(() => {
        const c = writer(WRITERS);
        return hydrateFaAsset(c, saveFaAssetIn(c, null, input));
      }, true),
    getAsset: (id) =>
      run(() => {
        const c = tenant().company;
        return hydrateFaAsset(c, findFaAsset(c, id));
      }, true),
    updateAsset: (id, input) =>
      run(() => {
        const c = writer(WRITERS);
        return hydrateFaAsset(c, saveFaAssetIn(c, id, input));
      }, true),
    deleteAsset: (id) =>
      run(() => {
        const c = writer(WRITERS);
        if (findFaAsset(c, id).status !== 'draft') fail(409, 'Зөвхөн ноорог хөрөнгийг устгах боломжтой');
        faState(c).assets = faState(c).assets.filter((a) => a.id !== id);
      }, true),
    activateAsset: (id, input) =>
      run(() => {
        const c = writer(WRITERS);
        return hydrateFaAsset(c, activateFaAssetIn(c, id, input));
      }, true),
    disposeAsset: (id, input) =>
      run(() => {
        const c = writer(WRITERS);
        return hydrateFaAsset(c, disposeFaAssetIn(c, id, input));
      }, true),
    cancelAssetDisposal: (id, input) =>
      run(() => {
        const c = writer(WRITERS);
        return hydrateFaAsset(c, cancelFaDisposalIn(c, id, input));
      }, true),
    getAssetSchedule: (id) => run(() => faSchedule(tenant().company, id), true),
    listDepreciationRuns: () =>
      run(
        () =>
          faState(tenant().company)
            .runs.map(faRunSummary)
            .sort((a, b) => b.year * 12 + b.month - (a.year * 12 + a.month) || b.postedAt.localeCompare(a.postedAt)),
        true,
      ),
    previewDepreciationRun: (input) => run(() => previewFaRunIn(tenant().company, input), true),
    createDepreciationRun: (input) =>
      run(() => {
        const c = writer(WRITERS);
        return faRunSummary(createFaRunIn(c, input));
      }, true),
    getDepreciationRun: (id) =>
      run(() => {
        const r = faState(tenant().company).runs.find((x) => x.id === id);
        if (!r) fail(404, 'Элэгдлийн тооцоо олдсонгүй');
        return r;
      }, true),
    cancelDepreciationRun: (id) =>
      run(() => {
        const c = writer(WRITERS);
        return faRunSummary(cancelFaRunIn(c, id));
      }, true),
    getAssetRegister: (q) => run(() => faRegisterIn(tenant().company, q), true),
    getAssetDepreciationReport: (q) => run(() => faDepreciationReportIn(tenant().company, q), true),

    /* Payroll (Цалин) */
    getPayrollParameters: (date) => run(() => parametersFor(date ?? today())),
    getPayrollSettings: () => run(() => hydratePrSettings(tenant().company), true),
    updatePayrollSettings: (input) => run(() => savePrSettingsIn(writer(['owner', 'chief_accountant']), input), true),
    listEmployees: (q) => run(() => listPrEmployeesIn(tenant().company, q)),
    createEmployee: (input) => run(() => savePrEmployeeIn(writer(WRITERS), null, input), true),
    getEmployee: (id) => run(() => hydratePrEmployee(tenant().company, findPrEmp(tenant().company, id)), true),
    listInsuredTypes: (date) => run((): InsuredType[] => insuredTypesFor(date ?? today()), true),
    listOrgUnits: (q) => run(() => listPrOrgUnitsIn(tenant().company, q?.kind, q?.includeInactive), true),
    createOrgUnit: (input) => run(() => savePrOrgUnitIn(writer(WRITERS), null, input), true),
    updateOrgUnit: (id, input) => run(() => savePrOrgUnitIn(writer(WRITERS), id, input), true),
    updateEmployee: (id, input) => run(() => savePrEmployeeIn(writer(WRITERS), id, input), true),
    listPayrollRuns: () =>
      run(() => {
        const rs = [...prState(tenant().company).runs].sort((a, b) => b.year * 12 + b.month - (a.year * 12 + a.month));
        return rs.map(prSummary);
      }, true),
    createPayrollRun: (input) => run(() => prFull(createPrRunIn(writer(WRITERS), input)), true),
    getPayrollRun: (id) => run(() => prFull(findPrRun(tenant().company, id)), true),
    listPayrollAdvances: (q) => run(() => listPrAdvancesIn(tenant().company, q), true),
    createPayrollAdvance: (input) => run(() => prAdvanceFull(tenant().company, createPrAdvanceIn(writer(WRITERS), input)), true),
    getPayrollAdvance: (id) => run(() => prAdvanceFull(tenant().company, findPrAdvance(tenant().company, id)), true),
    cancelPayrollAdvance: (id, input) => run(() => prAdvanceFull(tenant().company, cancelPrAdvanceIn(writer(WRITERS), id, input ?? {})), true),
    updatePayrollLine: (id, lineId, input) => run(() => prFull(updatePrLineIn(writer(WRITERS), id, lineId, input)), true),
    refreshPayrollRun: (id) => run(() => prFull(refreshPrRunIn(writer(WRITERS), id)), true),
    deletePayrollRun: (id) =>
      run(() => {
        const c = writer(WRITERS);
        prDraft(c, id);
        prState(c).runs = prState(c).runs.filter((r) => r.id !== id);
      }, true),
    postPayrollRun: (id) => run(() => prFull(postPrRunIn(writer(WRITERS), id)), true),
    cancelPayrollRun: (id) => run(() => prFull(cancelPrRunIn(writer(WRITERS), id)), true),
    getPayslip: (id, employeeId) => run(() => prPayslipIn(tenant().company, id, employeeId), true),
    getAverageWage: (employeeId, year, month) => run(() => prAverageWageIn(tenant().company, employeeId, year, month), true),
    getAnnualPayrollReport: (year) => run(() => prAnnualIn(tenant().company, year), true),

    /* Inventory (Бараа материал) */
    getInventorySettings: () => run(() => hydrateInventorySettings(tenant().company), true),
    updateInventorySettings: (input) => run(() => saveInventorySettingsIn(writer(['owner', 'chief_accountant']), input), true),
    listWarehouses: (includeInactive) =>
      run(() => {
        const c = tenant().company;
        inventorySettingsIn(c);
        return stockState(c)
          .warehouses.filter((w) => includeInactive || w.isActive)
          .sort((a, b) => a.code.localeCompare(b.code));
      }, true),
    createWarehouse: (input) => run(() => saveWarehouseIn(writer(WRITERS), null, input), true),
    updateWarehouse: (id, input) => run(() => saveWarehouseIn(writer(WRITERS), id, input), true),
    listItems: (q) =>
      run(() => {
        const c = tenant().company;
        inventorySettingsIn(c);
        const search = q.search?.trim().toLowerCase();
        const rows = stockState(c)
          .items.filter((i) => {
            if (q.type && i.type !== q.type) return false;
            if (q.isActive && String(i.isActive) !== q.isActive) return false;
            return !search || [i.code, i.name, i.barcode ?? ''].some((s) => s.toLowerCase().includes(search));
          })
          .sort((a, b) => a.code.localeCompare(b.code));
        const page = paginate(rows, q.page, q.pageSize);
        return { ...page, items: page.items.map((i) => hydrateItem(c, i)) };
      }, true),
    createItem: (input) =>
      run(() => {
        const c = writer(WRITERS);
        return hydrateItem(c, saveItemIn(c, null, input));
      }, true),
    getItem: (id) =>
      run(() => {
        const c = tenant().company;
        const it = stockState(c).items.find((x) => x.id === id);
        if (!it) fail(404, 'Бараа олдсонгүй');
        return hydrateItem(c, it);
      }),
    updateItem: (id, input) =>
      run(() => {
        const c = writer(WRITERS);
        return hydrateItem(c, saveItemIn(c, id, input));
      }, true),
    listInventoryDocuments: (q) => run(() => listInvDocsIn(tenant().company, q), true),
    getInventoryOpening: () => run(() => openingOverviewIn(tenant().company), true),
    createInventoryOpening: (input) =>
      run(() => {
        const c = writer(WRITERS);
        return hydrateInvDoc(c, createOpeningInvDocIn(c, input));
      }, true),
    createInventoryDocument: (input) =>
      run(() => {
        const c = writer(WRITERS);
        return hydrateInvDoc(c, createInvDocIn(c, input));
      }, true),
    getInventoryDocument: (id) =>
      run(() => {
        const c = tenant().company;
        return hydrateInvDoc(c, findInvDoc(c, id));
      }),
    updateInventoryDocument: (id, input) =>
      run(() => {
        const c = writer(WRITERS);
        assertNotInvoiceDoc(findInvDoc(c, id));
        return hydrateInvDoc(c, updateInvDocIn(c, id, input));
      }, true),
    deleteInventoryDocument: (id) =>
      run(() => {
        const c = writer(WRITERS);
        const doc = findInvDoc(c, id);
        assertNotInvoiceDoc(doc);
        if (doc.status !== 'draft') fail(409, 'Зөвхөн ноорог баримтыг устгах боломжтой');
        stockState(c).docs = stockState(c).docs.filter((d) => d.id !== id);
      }, true),
    postInventoryDocument: (id) =>
      run(() => {
        const c = writer(WRITERS);
        assertNotInvoiceDoc(findInvDoc(c, id));
        return hydrateInvDoc(c, postInvDocIn(c, id));
      }, true),
    cancelInventoryDocument: (id, input) =>
      run(() => {
        const c = writer(WRITERS);
        assertNotInvoiceDoc(findInvDoc(c, id));
        return hydrateInvDoc(c, cancelInvDocIn(c, id, input));
      }, true),
    getStockBalance: (q) =>
      run(() => {
        const c = tenant().company;
        inventorySettingsIn(c);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(q.date)) fail(400, 'Огноо YYYY-MM-DD форматтай байна');
        return computeBalanceReport(stockState(c).movements, stockItemRefs(c), stockState(c).warehouses, q);
      }),
    getStockSummary: (q) =>
      run(() => {
        const c = tenant().company;
        inventorySettingsIn(c);
        checkRange(q.from, q.to);
        return computeSummaryReport(stockState(c).movements, stockItemRefs(c), q);
      }),
    getItemCard: (q) =>
      run(() => {
        const c = tenant().company;
        inventorySettingsIn(c);
        checkRange(q.from, q.to);
        const it = stockItemRefs(c).find((i) => i.id === q.itemId);
        if (!it) fail(404, 'Бараа олдсонгүй');
        return computeItemCard(stockState(c).movements, it, stockState(c).warehouses, q);
      }),

    /* Members & invitations */
    listMembers: () =>
      run(() => {
        const company = member(['owner', 'chief_accountant']);
        const now = clock();
        const members: MemberDto[] = company.members.map((m) => {
          const u = db.users.find((x) => x.id === m.userId)!;
          return { userId: u.id, email: u.email, fullName: u.fullName, role: m.role, joinedAt: m.joinedAt ?? now.toISOString() };
        });
        const invitations: InvitationDto[] = pendingInvitations(company, now).map(publicInvitation);
        const overview: MembersOverview = {
          members,
          invitations,
          seatLimit: company.subscription?.plan.maxUsers ?? null,
          seatsUsed: members.length + invitations.length,
        };
        return overview;
      }),

    createInvitation: (input) =>
      run(() => {
        const company = member(['owner']);
        const user = currentUser();
        const data = parse(CreateInvitationInput, input);
        const email = data.email.trim().toLowerCase();
        if (company.members.some((m) => db.users.find((u) => u.id === m.userId)?.email === email))
          fail(409, 'Энэ хэрэглэгч аль хэдийн компанийн гишүүн байна');
        const now = clock();
        const pending = pendingInvitations(company, now);
        if (pending.some((i) => i.email === email)) fail(409, 'Энэ имэйлд хүчинтэй урилга аль хэдийн илгээгдсэн байна');
        const limit = company.subscription?.plan.maxUsers ?? null;
        if (seatLimitReached(company.members.length + pending.length, limit))
          fail(409, `Багцын хэрэглэгчийн хязгаар (${limit}) хүрсэн байна. Багцаа ахиулна уу.`);
        const inv: MockInvitation = {
          id: uid(),
          email,
          role: data.role,
          invitedByName: user.fullName,
          createdAt: now.toISOString(),
          expiresAt: inviteExpiry(now),
          token: generateInviteToken(),
          status: 'pending',
        };
        (company.invitations ??= []).push(inv);
        pushAudit(company, user, 'POST /api/members/invitations', { method: 'POST', path: '/api/members/invitations', entityId: inv.id, statusCode: 201, meta: { role: inv.role } });
        return { invitation: publicInvitation(inv), token: inv.token, emailSent: true };
      }, true),

    revokeInvitation: (id) =>
      run(() => {
        const company = member(['owner']);
        const inv = pendingInvitations(company, clock()).find((i) => i.id === id);
        if (!inv) fail(404, 'Урилга олдсонгүй');
        inv.status = 'revoked';
        pushAudit(company, currentUser(), 'DELETE /api/members/invitations/:id', { method: 'DELETE', path: `/api/members/invitations/${id}`, entityId: id, statusCode: 204 });
      }, true),

    updateMemberRole: (userId, role) =>
      run(() => {
        const company = member(['owner']);
        const data = parse(UpdateMemberInput, { role });
        const m = company.members.find((x) => x.userId === userId);
        if (!m) fail(404, 'Гишүүн олдсонгүй');
        if (m.role === 'owner' && data.role !== 'owner' && company.members.filter((x) => x.role === 'owner').length <= 1)
          fail(409, 'Компанид наад зах нь нэг эзэмшигч байх ёстой');
        m.role = data.role;
        pushAudit(company, currentUser(), 'PATCH /api/members/:userId', { method: 'PATCH', path: `/api/members/${userId}`, entityId: userId, statusCode: 200, meta: { role: data.role } });
        const u = db.users.find((x) => x.id === userId)!;
        return { userId, email: u.email, fullName: u.fullName, role: m.role, joinedAt: m.joinedAt ?? clock().toISOString() };
      }, true),

    removeMember: (userId) =>
      run(() => {
        const me = currentUser();
        const { company, role } = tenant();
        if (userId !== me.id) requireRole(role, ['owner']);
        const m = company.members.find((x) => x.userId === userId);
        if (!m) fail(404, 'Гишүүн олдсонгүй');
        if (m.role === 'owner' && company.members.filter((x) => x.role === 'owner').length <= 1)
          fail(409, 'Сүүлийн эзэмшигчийг хасах боломжгүй');
        company.members = company.members.filter((x) => x.userId !== userId);
        pushAudit(company, me, 'DELETE /api/members/:userId', { method: 'DELETE', path: `/api/members/${userId}`, entityId: userId, statusCode: 204 });
      }, true),

    getInvitationPreview: (token) =>
      run(() => {
        const user = currentUser();
        const { company, inv } = findInvitation(token);
        return {
          companyName: company.name,
          email: inv.email,
          role: inv.role,
          invitedByName: inv.invitedByName,
          expiresAt: inv.expiresAt,
          emailMatches: inv.email === user.email,
        };
      }),

    acceptInvitation: (token) =>
      run(() => {
        const user = currentUser();
        const { company, inv } = findInvitation(token);
        if (inv.email !== user.email) fail(403, `Энэ урилга ${inv.email} хаягт зориулагдсан байна`);
        if (!company.members.some((m) => m.userId === user.id)) company.members.push({ userId: user.id, role: inv.role, joinedAt: clock().toISOString() });
        inv.status = 'accepted';
        pushAudit(company, user, AuditAction.invitationAccepted, { meta: { role: inv.role } });
        return summaryFor(company, user.id);
      }, true),

    /* Audit log */
    listAuditLog: (q) =>
      run(() => {
        const company = member(['owner', 'chief_accountant']);
        const search = q.search?.trim().toLowerCase();
        // Улаанбаатарын өдрөөр (UTC+8) шүүнэ
        const ubDay = (iso: string) => new Date(new Date(iso).getTime() + 8 * 3_600_000).toISOString().slice(0, 10);
        const items = (company.audit ?? []).filter(
          (e) =>
            (!q.from || ubDay(e.at) >= q.from) &&
            (!q.to || ubDay(e.at) <= q.to) &&
            (!q.userId || e.userId === q.userId) &&
            (!q.method || e.method === q.method) &&
            (!search || e.action.toLowerCase().includes(search) || (e.path ?? '').toLowerCase().includes(search)),
        );
        return paginate(items, q.page, q.pageSize);
      }),
  };

  // Модулийн эрх: багцад ороогүй модулийн бичих method → 403 MODULE_NOT_IN_PLAN (унших нь нээлттэй)
  const guard = (module: BillingModuleCode): Promise<never> | null => {
    let allowed = true;
    try {
      const { company } = tenant();
      const mods = refreshSubscription(company, clock()).modules;
      allowed = !mods || mods.includes(module);
    } catch {
      return null;
    }
    if (allowed) return null;
    const err = new ModuleNotInPlanError(module);
    subscriptionEvents.emitModuleNotInPlan(err.message);
    return Promise.reject(err);
  };
  const guarded = api as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
  for (const name of Object.keys(guarded)) {
    const mod = writeModuleOf(name);
    const fn = guarded[name]!;
    if (mod) guarded[name] = (...a) => guard(mod) ?? fn(...a);
    else if (name === 'importData') {
      const modOf: Partial<Record<DataImportKind, BillingModuleCode>> = { items: 'inventory', employees: 'payroll', fixed_assets: 'fixed_assets' };
      guarded[name] = (...a) => {
        const m = modOf[a[0] as DataImportKind];
        return (m ? guard(m) : null) ?? fn(...a);
      };
    } else if (name === 'createInvoice' || name === 'updateInvoice') {
      guarded[name] = (...a) => {
        const input = a[a.length - 1] as { lines?: { itemId?: string | null }[] } | undefined;
        return (input?.lines?.some((l) => l.itemId) ? guard('inventory') : null) ?? fn(...a);
      };
    }
  }
  return api;
}
