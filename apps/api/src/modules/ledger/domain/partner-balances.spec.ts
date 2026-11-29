import { buildPartnerBalances, type PartnerSums } from './partner-balances';

const sums = (o: Partial<PartnerSums> & Pick<PartnerSums, 'partnerId' | 'partnerName' | 'accountCode'>): PartnerSums => ({
  registrationNumber: null,
  accountId: `acc-${o.accountCode}`,
  accountName: `Данс ${o.accountCode}`,
  openingDebit: '0',
  openingCredit: '0',
  periodDebit: '0',
  periodCredit: '0',
  ...o,
});

describe('buildPartnerBalances', () => {
  it('nets opening/closing to the natural side and keeps turnover gross', () => {
    const { rows } = buildPartnerBalances([
      sums({ partnerId: 'p1', partnerName: 'Бат', accountCode: '1201', openingDebit: '500', openingCredit: '200', periodDebit: '100', periodCredit: '600' }),
    ]);
    expect(rows[0]).toMatchObject({
      openingDebit: '300.00',
      openingCredit: '0.00',
      periodDebit: '100.00',
      periodCredit: '600.00',
      closingDebit: '0.00',
      closingCredit: '200.00',
    });
  });

  it('drops rows with zero balances and no movement, but keeps zero-closing rows with movement', () => {
    const { rows } = buildPartnerBalances([
      sums({ partnerId: 'p1', partnerName: 'А', accountCode: '1201', openingDebit: '100', openingCredit: '100' }),
      sums({ partnerId: 'p2', partnerName: 'Б', accountCode: '1201', periodDebit: '50', periodCredit: '50' }),
    ]);
    expect(rows.map((r) => r.partnerId)).toEqual(['p2']);
  });

  it('sorts by account code then partner name (Mongolian collation) and totals the rows', () => {
    const { rows, totals } = buildPartnerBalances([
      sums({ partnerId: 'p3', partnerName: 'Өлзий', accountCode: '3101', periodCredit: '70' }),
      sums({ partnerId: 'p2', partnerName: 'Оюун', accountCode: '1201', periodDebit: '30' }),
      sums({ partnerId: 'p1', partnerName: 'Батаа', accountCode: '1201', periodDebit: '20.50' }),
    ]);
    expect(rows.map((r) => `${r.accountCode}:${r.partnerName}`)).toEqual(['1201:Батаа', '1201:Оюун', '3101:Өлзий']);
    expect(totals).toEqual({
      openingDebit: '0.00',
      openingCredit: '0.00',
      periodDebit: '50.50',
      periodCredit: '70.00',
      closingDebit: '50.50',
      closingCredit: '70.00',
    });
  });
});
