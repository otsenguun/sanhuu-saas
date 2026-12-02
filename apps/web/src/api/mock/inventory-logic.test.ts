import { describe, expect, it } from 'vitest';
import {
  assertLatest,
  computeBalanceReport,
  computeItemCard,
  computeSummaryReport,
  issueAmount,
  lineAmount,
  planPosting,
  type StockMovement,
} from './inventory-logic';
import Decimal from 'decimal.js';

const item = { id: 'i1', code: 'A', name: 'Бараа А', unit: 'ш' };
const wh = [
  { id: 'w1', code: '01', name: 'Үндсэн' },
  { id: 'w2', code: '02', name: 'Салбар' },
];
let seq = 0;
const mv = (p: Partial<StockMovement> & Pick<StockMovement, 'date' | 'quantity' | 'amount'>): StockMovement => ({
  id: `m${++seq}`,
  seq,
  documentId: `d${seq}`,
  documentNumber: `ОР-${seq}`,
  documentType: 'receipt',
  reversal: false,
  itemId: 'i1',
  warehouseId: 'w1',
  unitCost: '0.000000',
  description: '',
  ...p,
});
const base = { warehouseId: 'w1', toWarehouseId: null, cancelledDocIds: new Set<string>(), itemLabel: () => 'Бараа А' };

describe('inventory costing', () => {
  it('lineAmount rounds half up to 2 dp', () => {
    expect(lineAmount('3', '0.335').toFixed(2)).toBe('1.01'); // 1.005 → 1.01
    expect(lineAmount('2.5', '10').toFixed(2)).toBe('25.00');
  });

  it('weighted average issue; full issue returns exact remaining amount', () => {
    const bal = { qty: new Decimal(3), amount: new Decimal('10.00') };
    expect(issueAmount(bal, 1).toFixed(2)).toBe('3.33');
    expect(issueAmount(bal, 3).toFixed(2)).toBe('10.00');
  });

  it('planPosting: issue costs at average, errors on negative stock and back-dated dates', () => {
    const movements = [mv({ date: '2026-01-10', quantity: '10', amount: '100.00' })];
    const plan = planPosting({ ...base, type: 'issue', date: '2026-01-11', lines: [{ itemId: 'i1', quantity: '4', unitCost: null, countedQuantity: null }], movements });
    expect(plan.movements[0]).toMatchObject({ quantity: '-4', amount: '-40.00', unitCost: '10.000000' });
    expect(plan.journal).toEqual([{ itemId: 'i1', kind: 'out', amount: '40.00' }]);
    expect(() => planPosting({ ...base, type: 'issue', date: '2026-01-11', lines: [{ itemId: 'i1', quantity: '11', unitCost: null, countedQuantity: null }], movements })).toThrow(/хүрэлцэхгүй/);
    expect(() => planPosting({ ...base, type: 'issue', date: '2026-01-09', lines: [{ itemId: 'i1', quantity: '1', unitCost: null, countedQuantity: null }], movements })).toThrow(/сүүлийн хөдөлгөөн/);
  });

  it('planPosting: lines of one document chain; adjustment shortage/surplus', () => {
    const movements = [mv({ date: '2026-01-10', quantity: '10', amount: '100.00' })];
    expect(() =>
      planPosting({
        ...base,
        type: 'issue',
        date: '2026-01-11',
        movements,
        lines: [
          { itemId: 'i1', quantity: '6', unitCost: null, countedQuantity: null },
          { itemId: 'i1', quantity: '6', unitCost: null, countedQuantity: null },
        ],
      }),
    ).toThrow();
    const short = planPosting({ ...base, type: 'adjustment', date: '2026-01-11', movements, lines: [{ itemId: 'i1', quantity: '0', unitCost: null, countedQuantity: '8' }] });
    expect(short.lines[0]).toMatchObject({ quantity: '-2', systemQuantity: '10', amount: '-20.00' });
    const surplus = planPosting({ ...base, type: 'adjustment', date: '2026-01-11', movements, lines: [{ itemId: 'i1', quantity: '0', unitCost: null, countedQuantity: '12' }] });
    expect(surplus.journal).toEqual([{ itemId: 'i1', kind: 'surplus', amount: '20.00' }]);
    const none = planPosting({ ...base, type: 'adjustment', date: '2026-01-11', movements: [], lines: [{ itemId: 'i1', quantity: '0', unitCost: '5', countedQuantity: '3' }] });
    expect(none.lines[0].amount).toBe('15.00');
    expect(() => planPosting({ ...base, type: 'adjustment', date: '2026-01-11', movements: [], lines: [{ itemId: 'i1', quantity: '0', unitCost: null, countedQuantity: '3' }] })).toThrow(/нэгж өртөг/);
  });

  it('assertLatest blocks when a later movement exists, ignoring cancelled documents', () => {
    const a = mv({ date: '2026-01-01', quantity: '5', amount: '50.00', documentId: 'A' });
    const b = mv({ date: '2026-01-02', quantity: '-1', amount: '-10.00', documentId: 'B' });
    expect(() => assertLatest([a, b], 'A', new Set())).toThrow(/сүүлийн/i);
    expect(() => assertLatest([a, b], 'A', new Set(['B']))).not.toThrow();
  });
});

describe('inventory reports', () => {
  const movements = [
    mv({ date: '2026-01-05', quantity: '10', amount: '100.00', documentId: 'r1', unitCost: '10.000000' }),
    mv({ date: '2026-02-05', quantity: '-4', amount: '-40.00', documentId: 'i1', documentType: 'issue', unitCost: '10.000000' }),
    mv({ date: '2026-02-10', quantity: '6', amount: '60.00', documentId: 'r2', unitCost: '10.000000', warehouseId: 'w2' }),
  ];

  it('balance report by date with totals', () => {
    const r = computeBalanceReport(movements, [item], wh, { date: '2026-02-06' });
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({ quantity: '6', amount: '60.00', averageCost: '10.000000' });
    expect(computeBalanceReport(movements, [item], wh, { date: '2026-02-28' }).totalAmount).toBe('120.00');
  });

  it('summary: opening + in - out = closing; totals add up', () => {
    const r = computeSummaryReport(movements, [item], { from: '2026-02-01', to: '2026-02-28' });
    expect(r.rows[0]).toMatchObject({ openingQuantity: '10', openingAmount: '100.00', inQuantity: '6', outQuantity: '4', closingQuantity: '12', closingAmount: '120.00' });
    expect(r.totals).toEqual({ openingAmount: '100.00', inAmount: '60.00', outAmount: '40.00', closingAmount: '120.00' });
    const w1 = computeSummaryReport(movements, [item], { from: '2026-02-01', to: '2026-02-28', warehouseId: 'w1' });
    expect(w1.rows[0].closingQuantity).toBe('6');
  });

  it('item card keeps signed amounts and a running balance', () => {
    const c = computeItemCard(movements, item, wh, { from: '2026-02-01', to: '2026-02-28' });
    expect(c.openingQuantity).toBe('10');
    expect(c.rows.map((r) => r.amount)).toEqual(['-40.00', '60.00']);
    expect(c.rows[0]).toMatchObject({ outQuantity: '4', inQuantity: null, balanceQuantity: '6', balanceAmount: '60.00' });
    expect(c.closingQuantity).toBe('12');
  });
});
