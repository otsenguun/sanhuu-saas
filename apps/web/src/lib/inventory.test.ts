import { describe, expect, it } from 'vitest';
import {
  changeDocType,
  computeLineAmount,
  draftFromDocument,
  formatQty,
  isDraftValid,
  parseInventoryInput,
  sanitizeQtyInput,
  sanitizeUnitCostInput,
  sumLineAmounts,
  toInventoryDocumentInput,
  validateInventoryDraft,
  type InvDocDraft,
} from './inventory';

const ID = '11111111-1111-4111-8111-111111111111';
const ID2 = '22222222-2222-4222-8222-222222222222';
const ACC = '33333333-3333-4333-8333-333333333333';

const base = (p: Partial<InvDocDraft>): InvDocDraft => ({
  ...draftFromDocument(null, { type: 'receipt', date: '2026-12-01', warehouseId: ID }),
  ...p,
});
const line = (p: Partial<InvDocDraft['lines'][number]>) => ({ key: 'k', itemId: ID2, quantity: '', unitCost: '', countedQuantity: '', description: '', ...p });

describe('inventory form logic', () => {
  it('computes line amounts with half-up 2dp and handles incomplete input', () => {
    expect(computeLineAmount('3', '0.335')).toBe('1.01');
    expect(computeLineAmount('1.5', '1234.5678')).toBe('1851.85');
    expect(computeLineAmount('', '5')).toBeNull();
    expect(sumLineAmounts([{ quantity: '2', unitCost: '1.25' }, { quantity: '1', unitCost: '' }])).toBe('2.50');
  });

  it('formats and sanitizes quantities', () => {
    expect(formatQty('1234.5000')).toBe('1,234.5');
    expect(formatQty('-0.12345')).toBe('-0.1235');
    expect(sanitizeQtyInput('1,000.12345')).toBeNull();
    expect(sanitizeQtyInput('12.5')).toBe('12.5');
    expect(sanitizeUnitCostInput('0.123456')).toBe('0.123456');
    expect(sanitizeUnitCostInput('0.1234567')).toBeNull();
  });

  it('maps a receipt draft to input, dropping irrelevant fields', () => {
    const d = base({ type: 'receipt', counterAccountId: ACC, partnerId: ID2, toWarehouseId: ID2, lines: [line({ quantity: '5', unitCost: '12.5', countedQuantity: '9' })] });
    expect(toInventoryDocumentInput(d)).toMatchObject({
      toWarehouseId: null,
      partnerId: ID2,
      counterAccountId: ACC,
      lines: [{ itemId: ID2, quantity: '5', unitCost: '12.5', countedQuantity: null }],
    });
    expect(parseInventoryInput(d).ok).toBe(true);
  });

  it('issue: no partner/unit cost; transfer: toWarehouse, no counter account; adjustment: counted qty, quantity 0', () => {
    const issue = toInventoryDocumentInput(base({ type: 'issue', counterAccountId: ACC, partnerId: ID2, lines: [line({ quantity: '2', unitCost: '9' })] }));
    expect(issue).toMatchObject({ partnerId: null, lines: [{ unitCost: null }] });
    const transfer = toInventoryDocumentInput(base({ type: 'transfer', toWarehouseId: ID2, counterAccountId: ACC, lines: [line({ quantity: '2' })] }));
    expect(transfer).toMatchObject({ toWarehouseId: ID2, counterAccountId: null });
    const adj = base({ type: 'adjustment', counterAccountId: ACC, lines: [line({ quantity: '7', countedQuantity: '4', unitCost: '' })] });
    expect(toInventoryDocumentInput(adj)).toMatchObject({ counterAccountId: null, lines: [{ quantity: '0', countedQuantity: '4', unitCost: null }] });
    expect(parseInventoryInput(adj).ok).toBe(true);
  });

  it('validates per type', () => {
    const e1 = validateInventoryDraft(base({ type: 'receipt', lines: [line({ quantity: '0', unitCost: '' })] }));
    expect(e1.header.counterAccountId).toBeTruthy();
    expect(e1.lines[0]).toMatchObject({ quantity: expect.any(String), unitCost: expect.any(String) });
    expect(validateInventoryDraft(base({ type: 'transfer', toWarehouseId: ID, lines: [line({ quantity: '1' })] })).header.toWarehouseId).toBeTruthy();
    expect(validateInventoryDraft(base({ type: 'adjustment', lines: [line({ countedQuantity: '' })] })).lines[0].countedQuantity).toBeTruthy();
    expect(isDraftValid(validateInventoryDraft(base({ type: 'issue', counterAccountId: ACC, lines: [line({ quantity: '1' })] })))).toBe(true);
  });

  it('changeDocType clears fields that do not apply and applies counter default', () => {
    const d = base({ type: 'receipt', partnerId: ID2, partnerLabel: 'X', counterAccountId: ACC, lines: [line({ quantity: '3' })] });
    const issue = changeDocType(d, 'issue', ID);
    expect(issue).toMatchObject({ type: 'issue', partnerId: '', counterAccountId: ID });
    expect(changeDocType(d, 'adjustment').counterAccountId).toBe('');
    expect(changeDocType(d, 'adjustment').lines[0].quantity).toBe('');
  });
});
