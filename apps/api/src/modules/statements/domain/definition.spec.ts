import { resolveChart } from '../../ledger/domain/chart';
import chartSeed from '../../ledger/seed/mn-chart-of-accounts.json';
import rawDefinition from '../definition/mn-statement-lines.json';
import { expandFormula, getStatementDefinition, parseDefinition, sectionAccepts } from './definition';
import { resolveAccountLines } from './mapping';

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

describe('Mongolian statement definition (mn-statement-lines.json)', () => {
  const def = getStatementDefinition();

  it('carries a note requiring certified-accountant verification against the official forms', () => {
    expect(def.note).toMatch(/нягтлан бодогч/);
    expect(def.note).toMatch(/маягт/);
  });

  it('defines the main СБТ and ОДТ lines in form order', () => {
    const bs = def.financialPosition.lines.map((l) => l.code);
    for (const code of [
      'BS_CASH',
      'BS_TRADE_RECEIVABLES',
      'BS_INVENTORIES',
      'BS_PREPAYMENTS',
      'BS_TOTAL_CURRENT_ASSETS',
      'BS_PPE',
      'BS_INTANGIBLE_ASSETS',
      'BS_TOTAL_ASSETS',
      'BS_TRADE_PAYABLES',
      'BS_TOTAL_CURRENT_LIABILITIES',
      'BS_LONG_TERM_BORROWINGS',
      'BS_TOTAL_LIABILITIES',
      'BS_SHARE_CAPITAL',
      'BS_RETAINED_EARNINGS',
      'BS_TOTAL_EQUITY',
      'BS_TOTAL_LIABILITIES_AND_EQUITY',
    ]) {
      expect(bs).toContain(code);
    }
    expect(bs.indexOf('BS_TOTAL_ASSETS')).toBeLessThan(bs.indexOf('BS_TRADE_PAYABLES'));
    expect(def.income.lines.map((l) => l.code)).toEqual(
      expect.arrayContaining([
        'IS_REVENUE',
        'IS_COST_OF_SALES',
        'IS_GROSS_PROFIT',
        'IS_ADMIN_EXPENSES',
        'IS_FX_GAINS_LOSSES',
        'IS_PROFIT_BEFORE_TAX',
        'IS_INCOME_TAX',
        'IS_NET_PROFIT',
      ]),
    );
    expect(def.byCode.get('IS_NET_PROFIT')!.ref).toBe('22');
  });

  it('gross profit = revenue − cost of sales; net profit expands to every income line once with its nature sign', () => {
    expect(Object.fromEntries(expandFormula('IS_GROSS_PROFIT', def.byCode))).toEqual({
      IS_REVENUE: 1,
      IS_COST_OF_SALES: -1,
    });
    const net = expandFormula('IS_NET_PROFIT', def.byCode);
    for (const l of def.income.lines.filter((x) => x.kind === 'line')) {
      expect([l.code, net.get(l.code)]).toEqual([l.code, l.nature === 'credit' ? 1 : -1]);
    }
  });

  it('total assets / total liabilities+equity cover every balance-sheet line exactly once', () => {
    const assets = expandFormula('BS_TOTAL_ASSETS', def.byCode);
    const le = expandFormula('BS_TOTAL_LIABILITIES_AND_EQUITY', def.byCode);
    for (const l of def.financialPosition.lines.filter((x) => x.kind === 'line')) {
      if (l.section === 'asset') expect([l.code, assets.get(l.code), le.has(l.code)]).toEqual([l.code, 1, false]);
      else expect([l.code, le.get(l.code), assets.has(l.code)]).toEqual([l.code, 1, false]);
    }
  });

  it('every postable account of the standard chart resolves to a compatible statement line', () => {
    const chart = resolveChart(chartSeed);
    const accounts = chart.map((a) => ({ id: a.code, code: a.code, parentId: a.parentCode, statementLine: a.statementLine }));
    const mapping = resolveAccountLines(accounts, new Map());
    const problems: string[] = [];
    for (const a of chart.filter((x) => !x.isGroup)) {
      const m = mapping.get(a.code)!;
      const line = m.lineCode ? def.byCode.get(m.lineCode) : undefined;
      if (!line || line.kind !== 'line') problems.push(`${a.code}: ${m.lineCode ?? 'unmapped'}`);
      else if (!sectionAccepts(line.section!, a.type)) problems.push(`${a.code} (${a.type}) → ${line.code}`);
    }
    expect(problems).toEqual([]);
    // seed-д заасан бүх код тодорхойлолтод байна
    for (const a of chart.filter((x) => x.statementLine)) expect(def.byCode.get(a.statementLine!)?.kind).toBe('line');
  });

  it('maps contra accounts to the line of the asset they reduce', () => {
    const chart = resolveChart(chartSeed);
    const accounts = chart.map((a) => ({ id: a.code, code: a.code, parentId: a.parentCode, statementLine: a.statementLine }));
    const mapping = resolveAccountLines(accounts, new Map());
    expect(mapping.get('2201')!.lineCode).toBe('BS_PPE'); // хуримтлагдсан элэгдэл
    expect(mapping.get('2309')!.lineCode).toBe('BS_INTANGIBLE_ASSETS');
    expect(mapping.get('1209')!.lineCode).toBe('BS_TRADE_RECEIVABLES');
    expect(mapping.get('6109')!.lineCode).toBe('IS_REVENUE'); // борлуулалтын буцаалт
    expect(mapping.get('6301')!.lineCode).toBe('IS_FX_GAINS_LOSSES');
    expect(mapping.get('8301')!.lineCode).toBe('IS_FX_GAINS_LOSSES');
    expect(mapping.get('5102')!.lineCode).toBe('BS_TREASURY_SHARES');
  });
});

describe('parseDefinition validation', () => {
  const fp = (d: ReturnType<typeof clone<typeof rawDefinition>>) => d.financialPosition.lines as Record<string, unknown>[];
  const inc = (d: ReturnType<typeof clone<typeof rawDefinition>>) => d.income.lines as Record<string, unknown>[];

  it('accepts the shipped definition', () => {
    expect(() => parseDefinition(clone(rawDefinition))).not.toThrow();
  });

  it('rejects duplicate codes', () => {
    const d = clone(rawDefinition);
    inc(d)[1].code = 'IS_REVENUE';
    expect(() => parseDefinition(d)).toThrow(/Duplicate/);
  });

  it('rejects a formula referencing a later or unknown line', () => {
    const d = clone(rawDefinition);
    const gross = inc(d).find((l) => l.code === 'IS_GROSS_PROFIT')!;
    gross.formula = ['IS_REVENUE', '-IS_INCOME_TAX'];
    expect(() => parseDefinition(d)).toThrow(/defined earlier/);
  });

  it('rejects a detail line without nature/section and a subtotal without formula', () => {
    const d1 = clone(rawDefinition);
    delete fp(d1)[2].nature;
    expect(() => parseDefinition(d1)).toThrow(/nature and section/);
    const d2 = clone(rawDefinition);
    delete inc(d2).find((l) => l.code === 'IS_GROSS_PROFIT')!.formula;
    expect(() => parseDefinition(d2)).toThrow(/requires a formula/);
  });

  it('rejects totals that miss a balance-sheet line (СБТ would not balance)', () => {
    const d = clone(rawDefinition);
    const sub = fp(d).find((l) => l.code === 'BS_TOTAL_CURRENT_ASSETS')!;
    sub.formula = (sub.formula as string[]).filter((c) => c !== 'BS_INVENTORIES');
    expect(() => parseDefinition(d)).toThrow(/total assets.*BS_INVENTORIES/);
  });

  it('rejects a net-profit formula with a wrong sign (would not equal the retained-earnings roll-in)', () => {
    const d = clone(rawDefinition);
    const pbt = inc(d).find((l) => l.code === 'IS_PROFIT_BEFORE_TAX')!;
    pbt.formula = (pbt.formula as string[]).map((c) => (c === '-IS_FINANCE_COSTS' ? 'IS_FINANCE_COSTS' : c));
    expect(() => parseDefinition(d)).toThrow(/net profit.*IS_FINANCE_COSTS/);
  });

  it('rejects an income line placed in the balance sheet section', () => {
    const d = clone(rawDefinition);
    fp(d)[2].section = 'income';
    expect(() => parseDefinition(d)).toThrow(/not allowed/);
  });
});

describe('sectionAccepts', () => {
  it('matches account types to sections', () => {
    expect(sectionAccepts('asset', 'asset')).toBe(true);
    expect(sectionAccepts('asset', 'liability')).toBe(false);
    expect(sectionAccepts('equity', 'equity')).toBe(true);
    expect(sectionAccepts('income', 'revenue')).toBe(true);
    expect(sectionAccepts('income', 'expense')).toBe(true);
    expect(sectionAccepts('income', 'asset')).toBe(false);
    expect(sectionAccepts('liability', 'expense')).toBe(false);
  });
});
