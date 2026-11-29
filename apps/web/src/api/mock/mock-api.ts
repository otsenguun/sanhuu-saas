import Decimal from 'decimal.js';
import {
  CreateAccountInput,
  CreateCompanyInput,
  JournalEntryInput,
  LoginInput,
  RegisterInput,
  ReverseInput,
  UpdateAccountInput,
  type Account,
  type AuthResponse,
  type CompanyRole,
  type CompanySummary,
  type EntryStatus,
  type FiscalPeriod,
  type JournalEntry,
  type JournalEntrySummary,
  type UserDto,
} from '@sanhuu/shared';
import type { z } from 'zod';
import type { ApiClient } from '../client';
import { ApiRequestError } from '../errors';
import { companyStore, tokenStore } from '../session';
import { safeStorage } from '@/lib/storage';
import { endOfMonth } from '@/lib/dates';
import { descendantIds } from '@/lib/account-tree';
import {
  computeGeneralLedger,
  computeTrialBalance,
  defaultNormalBalance,
  formatEntryNumber,
  type LedgerLine,
} from './ledger-logic';
import { CHART_TEMPLATE, DEMO_ENTRIES, DEMO_USER } from './seed';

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
  lines: StoredLine[];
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
};

type MockUser = { id: string; email: string; fullName: string; password: string };

export type MockDb = { version: 1; users: MockUser[]; companies: MockCompany[] };

const DB_KEY = 'sanhuu.mock.db.v1';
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

function periodsForYear(year: number): FiscalPeriod[] {
  return Array.from({ length: 12 }, (_, i) => ({
    id: uid(),
    year,
    month: i + 1,
    startDate: `${year}-${String(i + 1).padStart(2, '0')}-01`,
    endDate: endOfMonth(year, i + 1),
    status: 'open' as const,
  }));
}

/** Тухайн оны тайлант үеүдийг (байхгүй бол) үүсгэнэ. Компанийн эхлэх оноос өмнө, эсвэл ирэх оноос хойш бол үүсгэхгүй. */
function ensurePeriods(c: MockCompany, year: number): boolean {
  if (c.periods.some((p) => p.year === year)) return true;
  const maxYear = Math.max(new Date().getFullYear() + 1, c.startYear);
  if (year < c.startYear || year > maxYear) return false;
  c.periods.push(...periodsForYear(year));
  return true;
}

function periodFor(c: MockCompany, date: string): FiscalPeriod | undefined {
  ensurePeriods(c, Number(date.slice(0, 4)));
  return c.periods.find((p) => p.startDate <= date && date <= p.endDate);
}

function assertOpenPeriod(c: MockCompany, date: string): void {
  const p = periodFor(c, date);
  if (!p) fail(400, `${date} огноонд тохирох тайлант үе бүртгэгдээгүй байна`);
  if (p.status === 'closed') fail(400, `${p.year} оны ${p.month}-р сарын тайлант үе хаагдсан тул бичилт хийх боломжгүй`);
}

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
  });
  if (errors.length) fail(400, errors);
  return data.lines.map((l, i) => ({
    id: uid(),
    lineNo: i + 1,
    accountId: l.accountId,
    debit: new Decimal(l.debit).toFixed(2),
    credit: new Decimal(l.credit).toFixed(2),
    description: l.description?.trim() || null,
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
    lines: orig.lines.map((l) => ({ ...l, id: uid(), debit: l.credit, credit: l.debit })),
  };
  assignNumber(c, rev, postedAt);
  c.entries.push(rev);
  orig.status = 'reversed';
  orig.reversedById = rev.id;
  return rev;
}

function ledgerLines(c: MockCompany): LedgerLine[] {
  const out: LedgerLine[] = [];
  for (const e of c.entries) {
    if (e.status === 'draft' || !e.number) continue; // posted + reversed (эх бичилт нь сторнотойгоо хамт тооцогдоно)
    for (const l of e.lines) {
      out.push({
        entryId: e.id,
        entryNumber: e.number,
        date: e.date,
        postSeq: e.postSeq ?? 0,
        lineNo: l.lineNo,
        accountId: l.accountId,
        debit: l.debit,
        credit: l.credit,
        description: l.description ?? e.description,
      });
    }
  }
  return out;
}

function newCompany(input: CreateCompanyInput, ownerId: string, role: CompanyRole = 'owner'): MockCompany {
  const c: MockCompany = {
    id: uid(),
    name: input.name.trim(),
    registrationNumber: input.registrationNumber,
    isVatPayer: input.isVatPayer,
    fiscalYearStartMonth: input.fiscalYearStartMonth,
    startYear: input.startYear,
    members: [{ userId: ownerId, role }],
    accounts: buildAccounts(),
    periods: [],
    entries: [],
    numberSeq: {},
    postSeq: 0,
  };
  ensurePeriods(c, input.startYear);
  return c;
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

export function buildSeedDb(): MockDb {
  const user: MockUser = { id: uid(), ...DEMO_USER };
  const demo = newCompany(
    { name: 'Сайн Сан ХХК', registrationNumber: '6543210', isVatPayer: true, fiscalYearStartMonth: 1, startYear: 2026 },
    user.id,
    'owner',
  );
  const codeToId = new Map(demo.accounts.map((a) => [a.code, a.id]));
  for (const s of DEMO_ENTRIES) {
    const at = `${s.date}T09:00:00.000Z`;
    const e = createEntry(
      demo,
      {
        date: s.date,
        description: s.description,
        reference: s.reference,
        lines: s.lines.map(([code, debit, credit, description]) => ({
          accountId: codeToId.get(code)!,
          debit,
          credit,
          description,
        })),
      },
      at,
    );
    if (s.status === 'posted') {
      postEntry(demo, e.id, at);
      if (s.reverseOn) reverseEntry(demo, e.id, { date: s.reverseOn }, `${s.reverseOn}T10:00:00.000Z`);
    }
  }
  // 1, 2-р сарыг хаасан
  for (const p of demo.periods) if (p.year === 2026 && p.month <= 2) p.status = 'closed';

  const second = newCompany(
    { name: 'Хөх Тэнгэр Трейд ХХК', registrationNumber: '5123456', isVatPayer: false, fiscalYearStartMonth: 1, startYear: 2026 },
    user.id,
    'accountant',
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

  return { version: 1, users: [user], companies: [demo, second] };
}

function loadDb(): MockDb {
  const raw = safeStorage.get(DB_KEY);
  if (raw) {
    try {
      const db = JSON.parse(raw) as MockDb;
      if (db && db.version === 1 && Array.isArray(db.users) && Array.isArray(db.companies)) return db;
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
};

export function createMockApi(options: MockApiOptions = {}): ApiClient {
  const [minMs, maxMs] = options.latency ?? [120, 380];
  const persist = options.persist ?? true;
  const db: MockDb = options.db ?? (persist ? loadDb() : buildSeedDb());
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
        const c = newCompany(data, user.id, 'owner');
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
        const { company, role } = tenant();
        requireRole(role, ['owner', 'chief_accountant']);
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
        const { company, role } = tenant();
        requireRole(role, ['owner', 'chief_accountant']);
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
        const created = !company.periods.some((p) => p.year === year) && ensurePeriods(company, year);
        if (created) save();
        return company.periods.filter((p) => p.year === year).sort((a, b) => a.month - b.month);
      }),

    closePeriod: (id) =>
      run(() => {
        const { company, role } = tenant();
        requireRole(role, ['owner', 'chief_accountant']);
        const p = company.periods.find((x) => x.id === id);
        if (!p) fail(404, 'Тайлант үе олдсонгүй');
        if (p.status === 'closed') fail(409, 'Тайлант үе аль хэдийн хаагдсан байна');
        p.status = 'closed';
        return p;
      }, true),

    reopenPeriod: (id) =>
      run(() => {
        const { company, role } = tenant();
        requireRole(role, ['owner']);
        const p = company.periods.find((x) => x.id === id);
        if (!p) fail(404, 'Тайлант үе олдсонгүй');
        if (p.status === 'open') fail(409, 'Тайлант үе нээлттэй байна');
        p.status = 'open';
        return p;
      }, true),

    /* Journal entries */
    listJournalEntries: (q) =>
      run(() => {
        const { company } = tenant();
        const page = Math.max(1, Math.floor(q.page ?? 1));
        const pageSize = Math.min(200, Math.max(1, Math.floor(q.pageSize ?? 50)));
        const filtered = company.entries
          .filter((e) => (!q.from || e.date >= q.from) && (!q.to || e.date <= q.to) && (!q.status || e.status === q.status))
          .sort((a, b) =>
            a.date !== b.date ? (a.date < b.date ? 1 : -1) : b.createdAt.localeCompare(a.createdAt) || (b.postSeq ?? 0) - (a.postSeq ?? 0),
          );
        return {
          items: filtered.slice((page - 1) * pageSize, page * pageSize).map(summaryOf),
          total: filtered.length,
          page,
          pageSize,
        };
      }),

    createJournalEntry: (input) =>
      run(() => {
        const { company, role } = tenant();
        requireRole(role, WRITERS);
        return hydrate(company, createEntry(company, input));
      }, true),

    getJournalEntry: (id) =>
      run(() => {
        const { company } = tenant();
        return hydrate(company, findEntry(company, id));
      }),

    updateJournalEntry: (id, input) =>
      run(() => {
        const { company, role } = tenant();
        requireRole(role, WRITERS);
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
        const { company, role } = tenant();
        requireRole(role, WRITERS);
        const e = findEntry(company, id);
        if (e.status !== 'draft') fail(409, 'Зөвхөн ноорог бичилтийг устгах боломжтой');
        company.entries = company.entries.filter((x) => x.id !== id);
      }, true),

    postJournalEntry: (id) =>
      run(() => {
        const { company, role } = tenant();
        requireRole(role, WRITERS);
        return hydrate(company, postEntry(company, id));
      }, true),

    reverseJournalEntry: (id, input) =>
      run(() => {
        const { company, role } = tenant();
        requireRole(role, WRITERS);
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
  };
}
