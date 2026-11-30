import Decimal from 'decimal.js';
import {
  AccountTypeLabel,
  CancelCashDocumentInput,
  CashDocumentInput,
  CheckoutInput,
  CreateAccountInput,
  CreateCashBankAccountInput,
  CreateCompanyInput,
  CreateFiscalYearInput,
  CreatePartnerInput,
  CreateTransactionTemplateInput,
  JournalEntryInput,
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
  type AuthResponse,
  type BillingInvoice,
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
} from '@sanhuu/shared';
import type { z } from 'zod';
import type { ApiClient } from '../client';
import { ApiRequestError, PaymentRequiredError } from '../errors';
import { companyStore, subscriptionEvents, tokenStore } from '../session';
import { safeStorage } from '@/lib/storage';
import { endOfMonth, today } from '@/lib/dates';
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
  DAY_MS,
  MOCK_PLANS,
  advanceSubscription,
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

type MockCompany = {
  id: string;
  name: string;
  registrationNumber: string;
  isVatPayer: boolean;
  fiscalYearStartMonth: number;
  startYear: number;
  members: { userId: string; role: CompanyRole }[];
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
};

type MockUser = { id: string; email: string; fullName: string; password: string };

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
  return rev;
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

  return { version: 3, users: [user], companies: [demo, second], billingSeq: {} };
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

export function createMockApi(options: MockApiOptions = {}): ApiClient {
  const [minMs, maxMs] = options.latency ?? [120, 380];
  const persist = options.persist ?? true;
  const clock = options.now ?? (() => new Date());
  const payDelayMs = options.payDelayMs ?? DEFAULT_PAY_DELAY_MS;
  const db: MockDb = options.db ?? (persist ? loadDb() : buildSeedDb(clock()));
  const tokens = new Map<string, string>();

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

  return {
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
        if (!user) fail(401, 'Имэйл эсвэл нууц үг буруу байна');
        return issueToken(user);
      }),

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
        return { user: userDto(user), companies: myCompanies(user) };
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
        };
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
        return account;
      }, true),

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
        if (e.source === 'opening') fail(409, 'Эхний үлдэгдлийн бичилтийг «Эхний үлдэгдэл» хуудаснаас өөрчилнө үү');
        return hydrate(company, reverseEntry(company, id, input));
      }, true),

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
          qrText,
          qrImage: fakeQrImageBase64(id),
          paymentUrl: null,
          deeplinks: fakeDeeplinks(qrText),
        };
        company.billingInvoices.unshift(invoice);
        return invoice;
      }, true),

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
  };
}
