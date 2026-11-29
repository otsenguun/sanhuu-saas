import type { AccountType, StatementKind, StatementLineKind, StatementSection } from '@sanhuu/shared';
import { z } from 'zod';
import rawDefinition from '../definition/mn-statement-lines.json';

/**
 * Санхүүгийн тайлангийн мөрийн тодорхойлолт (JSON) — шалгаж уншина.
 * Цэвэр (pure) логик: DB, Nest-ээс хамаарахгүй.
 */

const CODE = /^[A-Z][A-Z0-9_]*$/;

const LineSchema = z.object({
  code: z.string().regex(CODE),
  ref: z.string().min(1),
  name: z.string().min(2),
  kind: z.enum(['header', 'line', 'subtotal', 'total']),
  level: z.number().int().min(0).max(6),
  nature: z.enum(['debit', 'credit']).optional(),
  section: z.enum(['asset', 'liability', 'equity', 'income']).optional(),
  formula: z.array(z.string().regex(/^-?[A-Z][A-Z0-9_]*$/)).optional(),
});

const DefinitionSchema = z.object({
  _note: z.string().min(10),
  version: z.number().int(),
  financialPosition: z.object({
    title: z.string(),
    totalAssetsLine: z.string(),
    totalLiabilitiesAndEquityLine: z.string(),
    retainedEarningsLine: z.string(),
    lines: z.array(LineSchema).min(1),
  }),
  income: z.object({
    title: z.string(),
    netProfitLine: z.string(),
    lines: z.array(LineSchema).min(1),
  }),
});

export type Nature = 'debit' | 'credit';

export interface FormulaTerm {
  code: string;
  sign: 1 | -1;
}

export interface LineDef {
  code: string;
  ref: string;
  name: string;
  statement: StatementKind;
  kind: StatementLineKind;
  level: number;
  /** Зөвхөн kind=line */
  nature: Nature | null;
  section: StatementSection | null;
  /** Зөвхөн subtotal/total */
  formula: FormulaTerm[];
}

export interface StatementDefinition {
  note: string;
  financialPosition: {
    title: string;
    lines: LineDef[];
    totalAssetsLine: string;
    totalLiabilitiesAndEquityLine: string;
    retainedEarningsLine: string;
  };
  income: { title: string; lines: LineDef[]; netProfitLine: string };
  byCode: Map<string, LineDef>;
}

const BS_SECTIONS: StatementSection[] = ['asset', 'liability', 'equity'];

/** Дансны төрөл ↔ мөрийн хэсэг нийцэх эсэх */
export function sectionAccepts(section: StatementSection, type: AccountType): boolean {
  switch (section) {
    case 'asset':
      return type === 'asset';
    case 'liability':
      return type === 'liability';
    case 'equity':
      return type === 'equity';
    case 'income':
      return type === 'revenue' || type === 'expense';
  }
}

/**
 * subtotal/total мөрийн томьёог kind=line мөрүүд хүртэл задлана: detail code → коэффициент.
 * (жишээ нь IS_PROFIT_BEFORE_TAX → {IS_REVENUE: 1, IS_COST_OF_SALES: -1, ...})
 */
export function expandFormula(code: string, byCode: Map<string, LineDef>): Map<string, number> {
  const out = new Map<string, number>();
  const visit = (c: string, coef: number, depth: number) => {
    if (depth > 50) throw new Error(`Statement formula too deep at ${c}`);
    const l = byCode.get(c);
    if (!l) throw new Error(`Unknown statement line ${c}`);
    if (l.kind === 'line') {
      out.set(c, (out.get(c) ?? 0) + coef);
      return;
    }
    for (const t of l.formula) visit(t.code, coef * t.sign, depth + 1);
  };
  visit(code, 1, 0);
  for (const [k, v] of out) if (v === 0) out.delete(k);
  return out;
}

function parseLines(statement: StatementKind, raw: z.infer<typeof LineSchema>[], byCode: Map<string, LineDef>): LineDef[] {
  const defined = new Set<string>();
  const lines: LineDef[] = [];
  for (const r of raw) {
    if (byCode.has(r.code)) throw new Error(`Duplicate statement line code: ${r.code}`);
    const formula: FormulaTerm[] = (r.formula ?? []).map((t) =>
      t.startsWith('-') ? { code: t.slice(1), sign: -1 } : { code: t, sign: 1 },
    );
    if (r.kind === 'line') {
      if (!r.nature || !r.section) throw new Error(`Statement line ${r.code}: kind=line requires nature and section`);
      if (formula.length) throw new Error(`Statement line ${r.code}: kind=line cannot have a formula`);
      const allowed: StatementSection[] = statement === 'income' ? ['income'] : BS_SECTIONS;
      if (!allowed.includes(r.section)) throw new Error(`Statement line ${r.code}: section ${r.section} not allowed`);
    } else {
      if (r.nature || r.section) throw new Error(`Statement line ${r.code}: only kind=line has nature/section`);
      if (r.kind === 'header' && formula.length) throw new Error(`Statement line ${r.code}: header cannot have a formula`);
      if (r.kind !== 'header' && !formula.length) throw new Error(`Statement line ${r.code}: ${r.kind} requires a formula`);
    }
    const seen = new Set<string>();
    for (const t of formula) {
      if (seen.has(t.code)) throw new Error(`Statement line ${r.code}: duplicate formula term ${t.code}`);
      seen.add(t.code);
      const target = byCode.get(t.code);
      if (!target || !defined.has(t.code)) {
        throw new Error(`Statement line ${r.code}: formula term ${t.code} must be defined earlier in the same statement`);
      }
      if (target.kind === 'header') throw new Error(`Statement line ${r.code}: formula term ${t.code} is a header`);
    }
    const line: LineDef = {
      code: r.code,
      ref: r.ref,
      name: r.name,
      statement,
      kind: r.kind,
      level: r.level,
      nature: r.nature ?? null,
      section: r.section ?? null,
      formula,
    };
    byCode.set(r.code, line);
    defined.add(r.code);
    lines.push(line);
  }
  return lines;
}

function requireLine(byCode: Map<string, LineDef>, code: string, statement: StatementKind, kinds: StatementLineKind[]) {
  const l = byCode.get(code);
  if (!l || l.statement !== statement || !kinds.includes(l.kind)) {
    throw new Error(`Statement definition: ${code} must be a ${kinds.join('/')} line of ${statement}`);
  }
  return l;
}

/** Томьёо яг эдгээр detail мөрүүдийг тус бүр хүлээгдсэн коэффициентоор хамрах ёстой */
function assertCoverage(label: string, actual: Map<string, number>, expected: Map<string, number>) {
  const problems: string[] = [];
  for (const [code, coef] of expected) {
    if (actual.get(code) !== coef) problems.push(`${code}: expected ${coef}, got ${actual.get(code) ?? 0}`);
  }
  for (const code of actual.keys()) if (!expected.has(code)) problems.push(`${code}: unexpected`);
  if (problems.length) throw new Error(`Statement definition: ${label} — ${problems.join('; ')}`);
}

/**
 * Шалгалт:
 *  - код давтагдахгүй; line → nature+section, subtotal/total → томьёо (зөвхөн өмнө тодорхойлсон мөрүүдээр), header → юу ч үгүй;
 *  - СБТ: нийт хөрөнгө = бүх asset мөр (+1), нийт өр+өмч = бүх liability/equity мөр (+1) — тэгвэл давхар бичилт
 *    тэнцсэн, бүх данс холбогдсон үед СБТ заавал тэнцэнэ;
 *  - ОДТ: цэвэр ашиг = credit мөр (+1), debit мөр (−1) бүгд яг нэг удаа — тэгвэл цэвэр ашиг = Σ(Кт−Дт) нь
 *    СБТ-ийн хуримтлагдсан ашигт нэмэх дүнтэй ижил.
 */
export function parseDefinition(input: unknown): StatementDefinition {
  const raw = DefinitionSchema.parse(input);
  const byCode = new Map<string, LineDef>();
  const bsLines = parseLines('financial_position', raw.financialPosition.lines, byCode);
  const isLines = parseLines('income', raw.income.lines, byCode);

  const fp = raw.financialPosition;
  requireLine(byCode, fp.totalAssetsLine, 'financial_position', ['subtotal', 'total']);
  requireLine(byCode, fp.totalLiabilitiesAndEquityLine, 'financial_position', ['subtotal', 'total']);
  const re = requireLine(byCode, fp.retainedEarningsLine, 'financial_position', ['line']);
  if (re.section !== 'equity' || re.nature !== 'credit') {
    throw new Error(`Statement definition: ${re.code} must be an equity line with credit nature`);
  }
  requireLine(byCode, raw.income.netProfitLine, 'income', ['subtotal', 'total']);

  const detail = (lines: LineDef[], pick: (l: LineDef) => number | null) =>
    new Map(
      lines
        .filter((l) => l.kind === 'line')
        .map((l) => [l.code, pick(l)] as const)
        .filter((e): e is readonly [string, number] => e[1] !== null),
    );
  assertCoverage(
    'total assets',
    expandFormula(fp.totalAssetsLine, byCode),
    detail(bsLines, (l) => (l.section === 'asset' ? 1 : null)),
  );
  assertCoverage(
    'total liabilities and equity',
    expandFormula(fp.totalLiabilitiesAndEquityLine, byCode),
    detail(bsLines, (l) => (l.section === 'liability' || l.section === 'equity' ? 1 : null)),
  );
  assertCoverage(
    'net profit',
    expandFormula(raw.income.netProfitLine, byCode),
    detail(isLines, (l) => (l.nature === 'credit' ? 1 : -1)),
  );

  return {
    note: raw._note,
    financialPosition: {
      title: fp.title,
      lines: bsLines,
      totalAssetsLine: fp.totalAssetsLine,
      totalLiabilitiesAndEquityLine: fp.totalLiabilitiesAndEquityLine,
      retainedEarningsLine: fp.retainedEarningsLine,
    },
    income: { title: raw.income.title, lines: isLines, netProfitLine: raw.income.netProfitLine },
    byCode,
  };
}

let cached: StatementDefinition | undefined;

/** Монгол СБТ/ОДТ-ийн тодорхойлолт (JSON-оос шалгаж уншсан, cache-тэй) */
export function getStatementDefinition(): StatementDefinition {
  cached ??= parseDefinition(rawDefinition);
  return cached;
}
