import { describe, expect, it } from 'vitest';
import { applyCategoryDefaults, disposalGainLoss, emptyAssetDraft, nextRunPeriod, parseAssetDraft, toAssetInput, yearsHint } from './fixed-assets';

const cat = { id: '3f2504e0-4f89-41d3-9a0c-0305e82c3301', defaultMethod: 'declining_balance' as const, defaultUsefulLifeMonths: 60, taxUsefulLifeMonths: 36 };

const valid = () => ({
  ...applyCategoryDefaults(emptyAssetDraft('2026-12-03'), cat),
  code: 'ҮХ-1',
  name: 'Сервер',
  cost: '1200000',
});

describe('asset form mapping', () => {
  it('category pick pre-fills method and lives', () => {
    const d = valid();
    expect([d.method, d.usefulLifeMonths, d.taxUsefulLifeMonths]).toEqual(['declining_balance', '60', '36']);
  });

  it('maps to contract input with normalized money and nulls', () => {
    const input = toAssetInput({ ...valid(), cost: '1,200,000.5', location: '  ', openingPeriod: '' });
    expect(input).toMatchObject({ cost: '1200000.50', salvageValue: '0.00', location: null, openingPeriod: null, usefulLifeMonths: 60, decliningFactor: '2' });
    const ok = parseAssetDraft(valid());
    expect(ok.ok).toBe(true);
  });

  it('ignores declining factor for straight line and reports field errors', () => {
    const sl = toAssetInput({ ...valid(), method: 'straight_line', decliningFactor: '9' });
    expect(sl.decliningFactor).toBe('2');
    const bad = parseAssetDraft({ ...valid(), salvageValue: '1200000', openingAccumulatedDepreciation: '100', openingPeriod: '', inServiceDate: '2026-01-01' });
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.errors.salvageValue).toBeTruthy();
      expect(bad.errors.openingPeriod).toBeTruthy();
      expect(bad.errors.inServiceDate).toBeTruthy();
    }
    const noLife = parseAssetDraft({ ...valid(), usefulLifeMonths: '' });
    expect(noLife.ok).toBe(false);
  });
});

describe('disposal and run helpers', () => {
  it('gain/loss preview = proceeds - NBV; write-off is a full loss', () => {
    expect(disposalGainLoss('800000.00', '1,000,000', 'sale')).toBe('200000.00');
    expect(disposalGainLoss('800000.00', '500000', 'sale')).toBe('-300000.00');
    expect(disposalGainLoss('800000.00', '500000', 'write_off')).toBe('-800000.00');
  });

  it('next run period follows the last posted run, ignoring cancelled', () => {
    const fb = { year: 2026, month: 12 };
    expect(nextRunPeriod([], fb)).toEqual(fb);
    expect(nextRunPeriod([{ year: 2026, month: 11, status: 'posted' }, { year: 2026, month: 12, status: 'cancelled' }], fb)).toEqual({ year: 2026, month: 12 });
    expect(nextRunPeriod([{ year: 2026, month: 12, status: 'posted' }], fb)).toEqual({ year: 2027, month: 1 });
  });

  it('years hint', () => {
    expect([yearsHint(60), yearsHint(66), yearsHint(8), yearsHint('')]).toEqual(['5 жил', '5 жил 6 сар', '8 сар', '']);
  });
});
