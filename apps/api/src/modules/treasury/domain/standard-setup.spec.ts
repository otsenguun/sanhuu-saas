import { resolveChart } from '../../ledger/domain/chart';
import chartSeed from '../../ledger/seed/mn-chart-of-accounts.json';
import { DEFAULT_CASH_BANK_ACCOUNTS, STANDARD_TEMPLATES } from './standard-setup';

describe('standard treasury setup', () => {
  const chart = new Map(resolveChart(chartSeed).map((a) => [a.code, a]));
  const cashCodes = new Set(DEFAULT_CASH_BANK_ACCOUNTS.map((a) => a.accountCode));

  it('default cash/bank accounts link to leaf asset accounts of the standard chart', () => {
    expect(DEFAULT_CASH_BANK_ACCOUNTS.map((a) => a.kind).sort()).toEqual(['bank', 'cash']);
    for (const a of DEFAULT_CASH_BANK_ACCOUNTS) {
      const acc = chart.get(a.accountCode);
      expect(acc).toBeDefined();
      expect(acc!.isGroup).toBe(false);
      expect(acc!.type).toBe('asset');
    }
  });

  it('has 12–16 templates with unique codes, both directions, counter accounts that are leaf and not cash/bank', () => {
    expect(STANDARD_TEMPLATES.length).toBeGreaterThanOrEqual(12);
    expect(STANDARD_TEMPLATES.length).toBeLessThanOrEqual(16);
    expect(new Set(STANDARD_TEMPLATES.map((t) => t.code)).size).toBe(STANDARD_TEMPLATES.length);
    expect(new Set(STANDARD_TEMPLATES.map((t) => t.direction))).toEqual(new Set(['receipt', 'payment']));
    for (const t of STANDARD_TEMPLATES) {
      const acc = chart.get(t.counterAccountCode);
      expect(acc).toBeDefined();
      expect(acc!.isGroup).toBe(false);
      expect(cashCodes.has(t.counterAccountCode)).toBe(false);
      expect(t.counterAccountCode.startsWith('110')).toBe(false);
    }
  });

  it('receivable collection and payable payment require a partner', () => {
    const byAccount = (code: string, direction: string) =>
      STANDARD_TEMPLATES.find((t) => t.counterAccountCode === code && t.direction === direction);
    expect(byAccount('1201', 'receipt')?.requiresPartner).toBe(true);
    expect(byAccount('3101', 'payment')?.requiresPartner).toBe(true);
  });
});
