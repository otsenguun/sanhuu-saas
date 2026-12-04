import { buildCashFlow, CASH_FLOW_LINES, classifyCashFlow, type CounterFlow } from './cash-flow';

const lines: Record<string, string> = {
  rev: 'IS_REVENUE',
  rec: 'BS_TRADE_RECEIVABLES',
  wages: 'BS_WAGES_PAYABLE',
  ppe: 'BS_PPE',
  loan: 'BS_SHORT_TERM_BORROWINGS',
  misc: 'BS_OTHER_CURRENT_LIABILITIES',
  gain: 'IS_FX_GAINS_LOSSES',
};
const f = (accountId: string, net: string, source = 'treasury', column = 0): CounterFlow => ({ column, source, accountId, net });
const row = (r: ReturnType<typeof buildCashFlow>, code: string) => r.rows.find((x) => x.code === code)!.current;

describe('classifyCashFlow', () => {
  it('uses the counter account statement line and direction, falling back to other', () => {
    expect(classifyCashFlow('BS_TRADE_RECEIVABLES', true)).toBe('CF_OP_IN_SALES');
    expect(classifyCashFlow('BS_PPE', false)).toBe('CF_INV_OUT_PPE');
    expect(classifyCashFlow('BS_PPE', true)).toBe('CF_INV_IN_PPE');
    expect(classifyCashFlow('BS_WAGES_PAYABLE', true)).toBe('CF_OP_IN_OTHER');
    expect(classifyCashFlow(null, false)).toBe('CF_OP_OUT_OTHER');
  });

  it('every rule target is a defined line', () => {
    const codes = new Set(CASH_FLOW_LINES.map((l) => l.code));
    const all = Object.values(lines).flatMap((l) => [classifyCashFlow(l, true), classifyCashFlow(l, false)]);
    expect(all.every((c) => codes.has(c))).toBe(true);
  });
});

describe('buildCashFlow', () => {
  it('builds sections, nets and reconciles opening + net = closing', () => {
    const r = buildCashFlow(
      [
        f('rev', '-1000.00'), // бэлэн борлуулалт: орлого Кт → +1000
        f('rec', '-500.00'), // авлага цуглуулсан
        f('wages', '300.00'), // цалин төлсөн
        f('ppe', '2000.00'), // үндсэн хөрөнгө
        f('loan', '-5000.00'), // зээл авсан
        f('misc', '50.00'),
        f('gain', '-25.00', 'fx_revaluation'),
        f('rev', '-10.00', 'treasury', 1),
      ],
      (id) => lines[id],
      ['100.00', '0.00'],
      ['4275.00', '10.00'],
    );
    expect(row(r, 'CF_OP_IN_SALES')).toBe('1500.00');
    expect(row(r, 'CF_OP_OUT_EMPLOYEES')).toBe('300.00');
    expect(row(r, 'CF_OP_OUT_OTHER')).toBe('50.00');
    expect(row(r, 'CF_OP_NET')).toBe('1150.00');
    expect(row(r, 'CF_INV_NET')).toBe('-2000.00');
    expect(row(r, 'CF_FIN_NET')).toBe('5000.00');
    expect(row(r, 'CF_FX')).toBe('25.00');
    expect(r.netChange).toEqual({ current: '4175.00', comparative: '10.00' });
    expect(r.closingCash).toEqual({ current: '4275.00', comparative: '10.00' });
    expect(r.balanced).toBe(true);
  });

  it('reports a difference when flows do not reconcile', () => {
    const r = buildCashFlow([f('rev', '-100.00')], (id) => lines[id], ['0', '0'], ['90', '0']);
    expect(r.balanced).toBe(false);
    expect(r.difference.current).toBe('-10.00');
  });
});
