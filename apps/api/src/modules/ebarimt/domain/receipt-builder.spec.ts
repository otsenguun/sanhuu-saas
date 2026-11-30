import { buildReceiptPayload, newBillIdSuffix, type ReceiptBuildInput, selectReceiptType } from './receipt-builder';

const base: Omit<ReceiptBuildInput, 'lines'> = {
  merchantTin: '37900846788',
  districtCode: '0101',
  branchNo: '001',
  posNo: '001',
  classificationCode: '0000000',
  measureUnit: 'ш',
  type: 'B2C_RECEIPT',
  paymentCode: 'CASH',
  billIdSuffix: '000123',
};

describe('buildReceiptPayload', () => {
  it('groups items per taxType and totals VAT/amount', () => {
    const p = buildReceiptPayload({
      ...base,
      lines: [
        { description: 'A', quantity: '2', vatTreatment: 'standard', totalAmount: '220.00', vatAmount: '20.00' },
        { description: 'B', quantity: '1', vatTreatment: 'exempt', totalAmount: '50.00', vatAmount: '0.00' },
        { description: 'C', quantity: '1', vatTreatment: 'standard', totalAmount: '110.00', vatAmount: '10.00' },
        { description: 'D', quantity: '1', vatTreatment: 'zero', totalAmount: '30.00', vatAmount: '0.00' },
        { description: 'E', quantity: '1', vatTreatment: 'none', totalAmount: '5.00', vatAmount: '0.00' },
      ],
    });
    expect(p.receipts.map((r) => r.taxType)).toEqual(['VAT_ABLE', 'VAT_ZERO', 'VAT_FREE', 'NOT_VAT']);
    expect(p.receipts[0]).toMatchObject({ totalAmount: '330.00', totalVAT: '30.00' });
    expect(p.receipts[0].items.map((i) => i.name)).toEqual(['A', 'C']);
    expect(p.receipts[0].items[0]).toMatchObject({ qty: '2', unitPrice: '110.00', totalAmount: '220.00', totalVAT: '20.00' });
    expect(p).toMatchObject({ totalAmount: '415.00', totalVAT: '30.00', totalCityTax: '0.00', merchantTin: base.merchantTin });
    expect(p.payments).toEqual([{ code: 'CASH', status: 'PAID', paidAmount: '415.00' }]);
  });

  it('rounds unit price half-up and keeps line totals exact', () => {
    const p = buildReceiptPayload({
      ...base,
      lines: [{ description: 'X', quantity: '3', vatTreatment: 'standard', totalAmount: '100.00', vatAmount: '9.09' }],
    });
    expect(p.receipts[0].items[0]).toMatchObject({ unitPrice: '33.33', totalAmount: '100.00' });
    expect(p.totalAmount).toBe('100.00');
  });

  it('B2B carries customerTin, B2C carries consumerNo only', () => {
    const lines = [{ description: 'A', quantity: '1', vatTreatment: 'standard', totalAmount: '11.00', vatAmount: '1.00' }];
    const b2b = buildReceiptPayload({ ...base, lines, type: 'B2B_RECEIPT', customerTin: '1234567', consumerNo: '999' });
    expect(b2b.customerTin).toBe('1234567');
    expect(b2b.consumerNo).toBeUndefined();
    const b2c = buildReceiptPayload({ ...base, lines, consumerNo: '999', customerTin: '1234567' });
    expect(b2c.customerTin).toBeUndefined();
    expect(b2c.consumerNo).toBe('999');
  });
});

describe('selectReceiptType', () => {
  it('B2B only for VAT-payer organization with a TIN', () => {
    expect(selectReceiptType({ partnerType: 'organization', partnerIsVatPayer: true, tin: '123' })).toBe('B2B_RECEIPT');
    expect(selectReceiptType({ partnerType: 'organization', partnerIsVatPayer: true, tin: null })).toBe('B2C_RECEIPT');
    expect(selectReceiptType({ partnerType: 'organization', partnerIsVatPayer: false, tin: '123' })).toBe('B2C_RECEIPT');
    expect(selectReceiptType({ partnerType: 'individual', partnerIsVatPayer: true, tin: '123' })).toBe('B2C_RECEIPT');
  });
});

describe('newBillIdSuffix', () => {
  it('is 6 digits', () => expect(newBillIdSuffix()).toMatch(/^\d{6}$/));
});
