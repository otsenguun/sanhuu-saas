import type { AccountType, StatementRow } from '@sanhuu/shared';
import { type AccountColumnSums, buildFinancialPosition, buildIncomeStatement, type StatementAccount } from './compute';
import { getStatementDefinition } from './definition';
import type { ResolvedMapping } from './mapping';

/**
 * Жижиг гараар бодсон сценари (тайлант багана; харьцуулах баганад зөвхөн Касс 4,000 / Капитал 4,000):
 *   Касс Дт 1,000 Кт 300 = 700;   Харилцах Дт 1,150 = 1,150
 *   Тоног төхөөрөмж Дт 5,000;     Хуримтлагдсан элэгдэл Кт 1,200  → ҮХ цэвэр 3,800
 *   Өглөг Кт 800; Капитал Кт 4,000; Халаасны хувьцаа Дт 200 (→ −200); Өмнөх ХА Кт 300
 *   Борлуулалт Кт 2,000; Буцаалт Дт 100; Өртөг Дт 900; Элэгдлийн зардал Дт 200;
 *   Ханшийн олз Кт 50; Ханшийн гарз Дт 30; ААНОАТ Дт 70
 *   → Цэвэр ашиг = 1,900 − 900 − 200 + 20 − 70 = 750; Хөрөнгө 5,650 = Өр 800 + Өмч (4,000 − 200 + 300 + 750)
 */
describe('statement computation', () => {
  const def = getStatementDefinition();
  const accounts: StatementAccount[] = [];
  const mapping = new Map<string, ResolvedMapping>();
  const account = (code: string, type: AccountType, lineCode: string | null) => {
    accounts.push({ id: code, code, name: `Данс ${code}`, type });
    mapping.set(code, { lineCode, origin: lineCode ? 'own' : null });
  };
  account('1101', 'asset', 'BS_CASH');
  account('1103', 'asset', 'BS_CASH');
  account('2102', 'asset', 'BS_PPE');
  account('2202', 'asset', 'BS_PPE');
  account('3101', 'liability', 'BS_TRADE_PAYABLES');
  account('5101', 'equity', 'BS_SHARE_CAPITAL');
  account('5102', 'equity', 'BS_TREASURY_SHARES');
  account('5301', 'equity', 'BS_RETAINED_EARNINGS');
  account('6101', 'revenue', 'IS_REVENUE');
  account('6109', 'revenue', 'IS_REVENUE');
  account('7101', 'expense', 'IS_COST_OF_SALES');
  account('7304', 'expense', 'IS_ADMIN_EXPENSES');
  account('6301', 'revenue', 'IS_FX_GAINS_LOSSES');
  account('8301', 'expense', 'IS_FX_GAINS_LOSSES');
  account('9101', 'expense', 'IS_INCOME_TAX');
  account('9900', 'asset', null);
  account('9950', 'expense', null);
  account('9990', 'asset', 'BS_TOTAL_ASSETS'); // буруу (дүнгийн мөр) — холбогдоогүйд тооцно

  type Cols = [[string, string], [string, string]?];
  const sums = (entries: Record<string, Cols>): AccountColumnSums =>
    new Map(
      Object.entries(entries).map(([id, [cur, cmp]]) => [
        id,
        [
          { debit: cur[0], credit: cur[1] },
          { debit: cmp?.[0] ?? '0', credit: cmp?.[1] ?? '0' },
        ],
      ]),
    );

  const base: Record<string, Cols> = {
    '1101': [['1000', '300'], ['4000', '0']],
    '1103': [['1150', '0']],
    '2102': [['5000', '0']],
    '2202': [['0', '1200']],
    '3101': [['0', '800']],
    '5101': [['0', '4000'], ['0', '4000']],
    '5102': [['200', '0']],
    '5301': [['0', '300']],
    '6101': [['0', '2000']],
    '6109': [['100', '0']],
    '7101': [['900', '0']],
    '7304': [['200', '0']],
    '6301': [['0', '50']],
    '8301': [['30', '0']],
    '9101': [['70', '0']],
  };

  const rowOf = (rows: StatementRow[], code: string) => {
    const r = rows.find((x) => x.code === code);
    if (!r) throw new Error(`no row ${code}`);
    return [r.current, r.comparative];
  };

  describe('financial position (СБТ)', () => {
    const r = buildFinancialPosition(def, accounts, mapping, sums(base));

    it('aggregates several accounts into one line and nets contra accounts', () => {
      expect(rowOf(r.rows, 'BS_CASH')).toEqual(['1850.00', '4000.00']);
      expect(rowOf(r.rows, 'BS_PPE')).toEqual(['3800.00', '0.00']); // 5,000 − 1,200 хуримтлагдсан элэгдэл
      expect(rowOf(r.rows, 'BS_TREASURY_SHARES')).toEqual(['-200.00', '0.00']);
    });

    it('computes subtotals and totals by formula; headers carry no amount', () => {
      expect(rowOf(r.rows, 'BS_TOTAL_CURRENT_ASSETS')).toEqual(['1850.00', '4000.00']);
      expect(rowOf(r.rows, 'BS_TOTAL_NON_CURRENT_ASSETS')).toEqual(['3800.00', '0.00']);
      expect(rowOf(r.rows, 'BS_TOTAL_ASSETS')).toEqual(['5650.00', '4000.00']);
      expect(rowOf(r.rows, 'BS_TOTAL_LIABILITIES')).toEqual(['800.00', '0.00']);
      expect(rowOf(r.rows, 'BS_H_ASSETS')).toEqual([null, null]);
      expect(r.rows.map((x) => x.code)).toEqual(def.financialPosition.lines.map((l) => l.code));
    });

    it('rolls unclosed profit into retained earnings and balances', () => {
      expect(r.unclosedProfit).toEqual({ current: '750.00', comparative: '0.00' });
      expect(rowOf(r.rows, 'BS_RETAINED_EARNINGS')).toEqual(['1050.00', '0.00']);
      expect(rowOf(r.rows, 'BS_TOTAL_EQUITY')).toEqual(['4850.00', '4000.00']);
      expect(r.totalLiabilitiesAndEquity).toEqual({ current: '5650.00', comparative: '4000.00' });
      expect(r).toMatchObject({ balanced: true, difference: { current: '0.00', comparative: '0.00' }, unmapped: [] });
    });

    it('reports unmapped accounts with balances (incl. unknown/non-detail line codes) and flags the imbalance', () => {
      const withUnmapped = sums({
        ...base,
        '1101': [['1000', '400'], ['4000', '0']], // Касс-аас 100 → холбогдоогүй данс руу
        '9900': [['100', '0']],
        '9990': [['0', '0'], ['5', '5']], // 0 үлдэгдэлтэй → анхааруулахгүй
      });
      const u = buildFinancialPosition(def, accounts, mapping, withUnmapped);
      expect(u.balanced).toBe(false);
      expect(u.difference).toEqual({ current: '-100.00', comparative: '0.00' });
      expect(u.unmapped).toEqual([
        { accountId: '9900', code: '9900', name: 'Данс 9900', type: 'asset', lineCode: null, current: '100.00', comparative: '0.00' },
      ]);

      const bad = buildFinancialPosition(def, accounts, mapping, sums({ ...base, '1101': [['1000', '310'], ['4000', '0']], '9990': [['10', '0']] }));
      expect(bad.unmapped).toEqual([expect.objectContaining({ code: '9990', lineCode: 'BS_TOTAL_ASSETS', current: '10.00' })]);
      expect(bad.balanced).toBe(false);
    });

    it('an unmapped revenue/expense account is not rolled into retained earnings either', () => {
      const u = buildFinancialPosition(def, accounts, mapping, sums({ ...base, '9950': [['40', '0']], '1103': [['1150', '40']] }));
      expect(u.unmapped.map((x) => x.code)).toEqual(['9950']);
      expect(u.unclosedProfit.current).toBe('750.00');
      expect(u.difference.current).toBe('-40.00');
    });
  });

  describe('income statement (ОДТ)', () => {
    const r = buildIncomeStatement(def, accounts, mapping, sums({ ...base, '9950': [['40', '0']], '9900': [['5', '0']] }));

    it('nets sales returns into revenue and FX gains with losses into one line', () => {
      expect(rowOf(r.rows, 'IS_REVENUE')).toEqual(['1900.00', '0.00']);
      expect(rowOf(r.rows, 'IS_FX_GAINS_LOSSES')).toEqual(['20.00', '0.00']);
    });

    it('computes gross profit, profit before tax, after tax and net profit', () => {
      expect(rowOf(r.rows, 'IS_COST_OF_SALES')).toEqual(['900.00', '0.00']);
      expect(rowOf(r.rows, 'IS_GROSS_PROFIT')).toEqual(['1000.00', '0.00']);
      expect(rowOf(r.rows, 'IS_ADMIN_EXPENSES')).toEqual(['200.00', '0.00']);
      expect(rowOf(r.rows, 'IS_PROFIT_BEFORE_TAX')).toEqual(['820.00', '0.00']);
      expect(rowOf(r.rows, 'IS_INCOME_TAX')).toEqual(['70.00', '0.00']);
      expect(rowOf(r.rows, 'IS_PROFIT_AFTER_TAX')).toEqual(['750.00', '0.00']);
      expect(r.netProfit).toEqual({ current: '750.00', comparative: '0.00' });
    });

    it('net profit equals the profit rolled into the balance sheet retained earnings', () => {
      const bs = buildFinancialPosition(def, accounts, mapping, sums(base));
      expect(r.netProfit.current).toBe(bs.unclosedProfit.current);
    });

    it('ignores balance-sheet accounts and warns only about unmapped revenue/expense accounts', () => {
      expect(r.unmapped).toEqual([expect.objectContaining({ code: '9950', type: 'expense', current: '40.00' })]);
    });

    it('a loss is negative and the comparative column is computed independently', () => {
      const loss = buildIncomeStatement(
        def,
        accounts,
        mapping,
        sums({ '6101': [['0', '100'], ['0', '500']], '7304': [['300', '0'], ['100', '0']] }),
      );
      expect(loss.netProfit).toEqual({ current: '-200.00', comparative: '400.00' });
      expect(rowOf(loss.rows, 'IS_GROSS_PROFIT')).toEqual(['100.00', '500.00']);
    });
  });
});
