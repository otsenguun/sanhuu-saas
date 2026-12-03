import { describe, expect, it } from 'vitest';
import type { Account } from '@sanhuu/shared';
import { computeDraftTotals, emptyInvoiceLine, hasInvoiceErrors, sanitizeQuantity, toInvoiceInput, validateInvoiceDraft, type InvoiceDraft } from './invoice-form';

const acc = (id: string, type: Account['type']): Account => ({
  id,
  code: id,
  name: id,
  type,
  normalBalance: type === 'asset' || type === 'expense' ? 'debit' : 'credit',
  parentId: null,
  isGroup: false,
  isActive: true,
  partnerLedger: null,
});
const UUID_P = '11111111-1111-4111-8111-111111111111';
const UUID_A = '22222222-2222-4222-8222-222222222222';
const accounts = [acc(UUID_A, 'revenue'), acc('33333333-3333-4333-8333-333333333333', 'expense')];

const draft = (patch: Partial<InvoiceDraft> = {}): InvoiceDraft => ({
  partnerId: UUID_P,
  partnerName: 'Бат',
  date: '2026-03-10',
  dueDate: '',
  reference: '',
  supplierInvoiceNumber: '',
  description: '',
  warehouseId: '',
  lines: [emptyInvoiceLine({ description: 'Бараа', accountId: UUID_A, quantity: '2', unitPrice: '1000' })],
  ...patch,
});

describe('invoice form helpers', () => {
  it('computes live totals with per-line half-up VAT', () => {
    const d = draft({
      lines: [
        emptyInvoiceLine({ quantity: '1', unitPrice: '0.05' }),
        emptyInvoiceLine({ quantity: '1', unitPrice: '0.05' }),
        emptyInvoiceLine({ quantity: '2.5', unitPrice: '10', vatTreatment: 'none' }),
      ],
    });
    const t = computeDraftTotals(d.lines, '10.00');
    expect(t.vat).toBe('0.02');
    expect(t.net).toBe('25.10');
    expect(t.total).toBe('25.12');
    // Хоосон тоо/үнэ 0 гэж тооцогдоно
    expect(computeDraftTotals([emptyInvoiceLine({ quantity: '', unitPrice: '' })], '10.00').total).toBe('0.00');
  });

  it('sanitizes quantity to 4 decimals', () => {
    expect(sanitizeQuantity('1.2345')).toBe('1.2345');
    expect(sanitizeQuantity('1.23456')).toBeNull();
    expect(sanitizeQuantity('abc')).toBeNull();
    expect(sanitizeQuantity('')).toBe('');
  });

  it('validates the draft', () => {
    expect(hasInvoiceErrors(validateInvoiceDraft(draft(), 'sales', accounts, true))).toBe(false);
    expect(validateInvoiceDraft(draft({ partnerId: '' }), 'sales', accounts, true).partnerId).toBeTruthy();
    expect(validateInvoiceDraft(draft({ dueDate: '2026-03-01' }), 'sales', accounts, true).dueDate).toBeTruthy();
    // Борлуулалтад зардлын данс, VAT төлөгч биш компанид VAT-тай мөр буруу
    const wrongAcc = draft({ lines: [emptyInvoiceLine({ description: 'x', accountId: accounts[1].id, unitPrice: '1' })] });
    const e = validateInvoiceDraft(wrongAcc, 'sales', accounts, false);
    const key = wrongAcc.lines[0].key;
    expect(e.line[key].accountId).toBeTruthy();
    expect(e.line[key].vatTreatment).toBeTruthy();
    expect(validateInvoiceDraft(draft({ lines: [emptyInvoiceLine()] }), 'sales', accounts, true).lines).toBeTruthy();
  });

  it('builds a contract-valid input', () => {
    const input = toInvoiceInput('purchase', draft({ supplierInvoiceNumber: ' S-1 ', dueDate: '2026-04-01' }));
    expect(input).toMatchObject({ partnerId: UUID_P, dueDate: '2026-04-01', supplierInvoiceNumber: 'S-1' });
    expect(input.lines[0]).toMatchObject({ quantity: '2', unitPrice: '1000.00', vatTreatment: 'standard' });
  });

  it('requires a warehouse when a line has an item and maps itemId/warehouseId', () => {
    const UUID_I = '44444444-4444-4444-8444-444444444444';
    const UUID_W = '55555555-5555-4555-8555-555555555555';
    const withItem = draft({ lines: [emptyInvoiceLine({ description: 'Дэвтэр', itemId: UUID_I, accountId: UUID_A, quantity: '1.5', unitPrice: '10' })] });
    expect(validateInvoiceDraft(withItem, 'sales', accounts, true).warehouseId).toBeTruthy();
    const ok = { ...withItem, warehouseId: UUID_W };
    expect(validateInvoiceDraft(ok, 'sales', accounts, true).warehouseId).toBeUndefined();
    const input = toInvoiceInput('sales', ok);
    expect(input.warehouseId).toBe(UUID_W);
    expect(input.lines[0].itemId).toBe(UUID_I);
    expect(input.lines[0].quantity).toBe('1.5');
    // Бараагүй нэхэмжлэхэд агуулах null
    expect(toInvoiceInput('sales', { ...draft(), warehouseId: UUID_W }).warehouseId).toBeNull();
    expect(toInvoiceInput('sales', draft()).lines[0].itemId).toBeNull();
    // Худалдан авалтын бараатай мөрөнд данс шаардахгүй, fallback илгээнэ
    const pur = draft({ warehouseId: UUID_W, lines: [emptyInvoiceLine({ description: 'Дэвтэр', itemId: UUID_I, unitPrice: '10' })] });
    expect(validateInvoiceDraft(pur, 'purchase', accounts, true).line).toEqual({});
    expect(toInvoiceInput('purchase', pur, accounts[1].id).lines[0].accountId).toBe(accounts[1].id);
  });
});
