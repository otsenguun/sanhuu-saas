import { buildReceiptPayload } from '../../ebarimt/domain/receipt-builder';
import { buildSubscriptionLine, receiptBackoffMs, vatOf } from './receipt-plan';

describe('receipt-plan', () => {
  it('vatOf: 10/110, half-up 2dp', () => {
    expect(vatOf('99000.00')).toBe('9000.00');
    expect(vatOf('49000.00')).toBe('4454.55');
    expect(vatOf('0.05')).toBe('0.00');
    expect(vatOf('0.06')).toBe('0.01');
  });

  it('line: VAT payer → standard, otherwise none/0', () => {
    const a = buildSubscriptionLine({ planName: 'Бизнес багц', period: 'monthly', amount: '99000', vatPayer: true });
    expect(a).toEqual({
      description: 'Санхүү SaaS — Бизнес багц (1 сар)',
      quantity: '1',
      vatTreatment: 'standard',
      totalAmount: '99000.00',
      vatAmount: '9000.00',
    });
    const b = buildSubscriptionLine({ planName: 'Бизнес багц', period: 'yearly', amount: '990000.00', vatPayer: false });
    expect(b).toMatchObject({ vatTreatment: 'none', vatAmount: '0.00', description: expect.stringContaining('1 жил') });
  });

  it('payload totals match invoice amount', () => {
    const line = buildSubscriptionLine({ planName: 'X', period: 'monthly', amount: '49000.00', vatPayer: true });
    const p = buildReceiptPayload({
      merchantTin: '1',
      districtCode: '0101',
      branchNo: '001',
      posNo: '001',
      classificationCode: 'c',
      measureUnit: 'ш',
      lines: [line],
      type: 'B2C_RECEIPT',
      paymentCode: 'PAYMENT_CARD',
      billIdSuffix: '000001',
    });
    expect(p).toMatchObject({ totalAmount: '49000.00', totalVAT: '4454.55' });
    expect(p.receipts[0].taxType).toBe('VAT_ABLE');
  });

  it('backoff: 2^attempts minutes, capped at 6h', () => {
    expect(receiptBackoffMs(1)).toBe(2 * 60_000);
    expect(receiptBackoffMs(3)).toBe(8 * 60_000);
    expect(receiptBackoffMs(20)).toBe(6 * 60 * 60_000);
  });
});
