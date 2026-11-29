import { buildTrialBalance, type RawSums, type TbAccount } from './trial-balance';

const acc = (id: string, code: string, parentId: string | null, isGroup = false): TbAccount => ({
  id,
  code,
  name: `Данс ${code}`,
  parentId,
  isGroup,
});
const sums = (od: string, oc: string, pd: string, pc: string): RawSums => ({
  openingDebit: od,
  openingCredit: oc,
  periodDebit: pd,
  periodCredit: pc,
});

// 1000 (group) ─ 1100 (group) ─ 1101 cash, 1102 bank ; 1200 (group) ─ 1201 AR (zero) ; 3000 (group) ─ 3101 AP ; 6000 ─ 6101 revenue
const accounts: TbAccount[] = [
  acc('g1000', '1000', null, true),
  acc('g1100', '1100', 'g1000', true),
  acc('a1102', '1102', 'g1100'),
  acc('a1101', '1101', 'g1100'),
  acc('g1200', '1200', 'g1000', true),
  acc('a1201', '1201', 'g1200'),
  acc('g3000', '3000', null, true),
  acc('a3101', '3101', 'g3000'),
  acc('g6000', '6000', null, true),
  acc('a6101', '6101', 'g6000'),
];

describe('buildTrialBalance', () => {
  // Opening: cash 1000 Dt / AP 1000 Kt. Period: sale cash 500 / revenue 500; pay AP from bank 300 (bank goes credit).
  const data = new Map<string, RawSums>([
    ['a1101', sums('1000.00', '0', '500.00', '0')],
    ['a1102', sums('0', '0', '0', '300.00')],
    ['a3101', sums('0', '1000.00', '300.00', '0')],
    ['a6101', sums('0', '0', '0', '500.00')],
  ]);
  const tb = buildTrialBalance(accounts, data);
  const row = (code: string) => tb.rows.find((r) => r.code === code);

  it('orders rows by code (tree order) with depth levels', () => {
    expect(tb.rows.map((r) => [r.code, r.level])).toEqual([
      ['1000', 0],
      ['1100', 1],
      ['1101', 2],
      ['1102', 2],
      ['3000', 0],
      ['3101', 1],
      ['6000', 0],
      ['6101', 1],
    ]);
  });

  it('omits all-zero accounts that are not ancestors of non-zero ones', () => {
    expect(row('1200')).toBeUndefined();
    expect(row('1201')).toBeUndefined();
  });

  it('shows opening/closing net on the natural side and period turnover gross', () => {
    expect(row('1102')).toMatchObject({
      openingDebit: '0.00',
      openingCredit: '0.00',
      periodDebit: '0.00',
      periodCredit: '300.00',
      closingDebit: '0.00',
      closingCredit: '300.00',
    });
    expect(row('3101')).toMatchObject({
      openingDebit: '0.00',
      openingCredit: '1000.00',
      periodDebit: '300.00',
      periodCredit: '0.00',
      closingDebit: '0.00',
      closingCredit: '700.00',
    });
  });

  it('rolls leaf balances up the parent chain (net of mixed-side children)', () => {
    // 1100 = cash 1500 Dt + bank 300 Kt → closing 1200 Dt; turnover gross 500 / 300
    expect(row('1100')).toMatchObject({
      isGroup: true,
      openingDebit: '1000.00',
      periodDebit: '500.00',
      periodCredit: '300.00',
      closingDebit: '1200.00',
      closingCredit: '0.00',
    });
    expect(row('1000')).toMatchObject({ closingDebit: '1200.00', closingCredit: '0.00' });
  });

  it('totals = leaf rows only and balance', () => {
    expect(tb.totals).toEqual({
      openingDebit: '1000.00',
      openingCredit: '1000.00',
      periodDebit: '800.00',
      periodCredit: '800.00',
      closingDebit: '1500.00',
      closingCredit: '1500.00',
    });
  });

  it('keeps an account whose opening is non-zero but has no period movement', () => {
    const t = buildTrialBalance(accounts, new Map([['a1201', sums('50', '0', '0', '0')], ['a3101', sums('0', '50', '0', '0')]]));
    expect(t.rows.map((r) => r.code)).toEqual(['1000', '1200', '1201', '3000', '3101']);
    expect(t.totals.closingDebit).toBe('50.00');
  });

  it('returns no rows and zero totals with no activity', () => {
    const t = buildTrialBalance(accounts, new Map());
    expect(t.rows).toEqual([]);
    expect(t.totals.closingDebit).toBe('0.00');
  });

  it('does not loop forever on a (corrupt) hierarchy cycle', () => {
    const cyc = [acc('x', '100', 'y', true), acc('y', '200', 'x', true), acc('r', '300', null, true), acc('z', '301', 'r')];
    // x and y are unreachable from roots (cycle) → not visited; the reachable tree still works
    const t = buildTrialBalance(cyc, new Map([['z', sums('0', '0', '5', '0')]]));
    expect(t.rows.map((r) => r.code)).toEqual(['300', '301']);
  });
});
