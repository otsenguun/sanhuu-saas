import { defaultNormalBalance, resolveChart } from './chart';
import seed from '../seed/mn-chart-of-accounts.json';

describe('defaultNormalBalance', () => {
  it('asset/expense → debit, others → credit', () => {
    expect(defaultNormalBalance('asset')).toBe('debit');
    expect(defaultNormalBalance('expense')).toBe('debit');
    expect(defaultNormalBalance('liability')).toBe('credit');
    expect(defaultNormalBalance('equity')).toBe('credit');
    expect(defaultNormalBalance('revenue')).toBe('credit');
  });
});

describe('Mongolian standard chart seed', () => {
  const chart = resolveChart(seed);
  const byCode = new Map(chart.map((a) => [a.code, a]));

  it('has a note requiring accountant verification', () => {
    expect(seed._note).toMatch(/нягтлан бодогч/);
  });

  it('has a reasonable size with group and postable accounts', () => {
    expect(chart.length).toBeGreaterThanOrEqual(80);
    expect(chart.length).toBeLessThanOrEqual(200);
    expect(chart.filter((a) => !a.isGroup).length).toBeGreaterThan(100);
  });

  it('every group has at least one child and every leaf belongs to a group', () => {
    for (const g of chart.filter((a) => a.isGroup)) {
      expect(chart.some((a) => a.parentCode === g.code)).toBe(true);
    }
    for (const l of chart.filter((a) => !a.isGroup)) expect(l.parentCode).not.toBeNull();
  });

  it('contains the key Mongolian accounts with correct type and normal balance', () => {
    const expectAccount = (name: string, type: string, normal: string) => {
      const a = chart.find((x) => x.name === name && !x.isGroup);
      expect(a).toBeDefined();
      expect([a!.type, a!.normalBalance, a!.isGroup]).toEqual([type, normal, false]);
    };
    expectAccount('Касс (төгрөг)', 'asset', 'debit');
    expectAccount('Харилцах данс (төгрөг)', 'asset', 'debit');
    expectAccount('НӨАТ-ын авлага', 'asset', 'debit');
    expectAccount('Барилга, байгууламжийн хуримтлагдсан элэгдэл', 'asset', 'credit');
    expectAccount('Дансны өглөг', 'liability', 'credit');
    expectAccount('НДШ-ийн өглөг', 'liability', 'credit');
    expectAccount('ХХОАТ-ын өглөг', 'liability', 'credit');
    expectAccount('ААНОАТ-ын өглөг', 'liability', 'credit');
    expectAccount('Хувьцаат капитал', 'equity', 'credit');
    expectAccount('Халаасны хувьцаа', 'equity', 'debit');
    expectAccount('Бараа борлуулсны орлого', 'revenue', 'credit');
    expectAccount('Борлуулалтын буцаалт, хөнгөлөлт', 'revenue', 'debit');
    expectAccount('Гадаад валютын ханшийн зөрүүний олз', 'revenue', 'credit');
    expectAccount('Борлуулсан барааны өртөг', 'expense', 'debit');
    expectAccount('Гадаад валютын ханшийн зөрүүний гарз', 'expense', 'debit');
    expectAccount('ААНОАТ-ын зардал', 'expense', 'debit');
  });

  it('children inherit the type of their parent', () => {
    for (const a of chart) {
      if (a.parentCode) expect(a.type).toBe(byCode.get(a.parentCode)!.type);
    }
  });

  it('codes satisfy the API code rule', () => {
    for (const a of chart) expect(a.code).toMatch(/^\d{3,10}$/);
  });
});

describe('resolveChart validation', () => {
  const base = { _note: 'x', version: 1 };
  it('rejects duplicates, unknown/late parents, leaf parents, type mismatch, untyped roots', () => {
    expect(() =>
      resolveChart({ ...base, accounts: [{ code: '100', name: 'Aa', type: 'asset' }, { code: '100', name: 'Bb', type: 'asset' }] }),
    ).toThrow(/Duplicate/);
    expect(() => resolveChart({ ...base, accounts: [{ code: '101', name: 'Aa', parent: '100' }] })).toThrow(/parent/);
    expect(() =>
      resolveChart({ ...base, accounts: [{ code: '100', name: 'Aa', type: 'asset' }, { code: '101', name: 'Bb', parent: '100' }] }),
    ).toThrow(/not a group/);
    expect(() =>
      resolveChart({
        ...base,
        accounts: [
          { code: '100', name: 'Aa', type: 'asset', isGroup: true },
          { code: '101', name: 'Bb', parent: '100', type: 'expense' },
        ],
      }),
    ).toThrow(/type/);
    expect(() => resolveChart({ ...base, accounts: [{ code: '100', name: 'Aa' }] })).toThrow(/type/);
  });
});
