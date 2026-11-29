import { resolveAccountLines } from './mapping';

describe('resolveAccountLines', () => {
  const acc = (id: string, parentId: string | null, statementLine: string | null = null) => ({
    id,
    code: id,
    parentId,
    statementLine,
  });

  it('own setting wins, children inherit from the nearest ancestor', () => {
    const m = resolveAccountLines(
      [acc('1300', null, 'BS_OTHER_RECEIVABLES'), acc('1301', '1300', 'BS_TAX_RECEIVABLES'), acc('1309', '1300'), acc('1310', '1309')],
      new Map(),
    );
    expect(m.get('1301')).toEqual({ lineCode: 'BS_TAX_RECEIVABLES', origin: 'own' });
    expect(m.get('1309')).toEqual({ lineCode: 'BS_OTHER_RECEIVABLES', origin: 'inherited' });
    expect(m.get('1310')).toEqual({ lineCode: 'BS_OTHER_RECEIVABLES', origin: 'inherited' });
    expect(m.get('1300')).toEqual({ lineCode: 'BS_OTHER_RECEIVABLES', origin: 'own' });
  });

  it('falls back to the standard chart by code at each level (companies created before the column existed)', () => {
    const standard = new Map([
      ['1300', 'BS_OTHER_RECEIVABLES'],
      ['1301', 'BS_TAX_RECEIVABLES'],
    ]);
    const m = resolveAccountLines([acc('1300', null), acc('1301', '1300'), acc('1309', '1300'), acc('1399', '1300')], standard);
    expect(m.get('1301')).toEqual({ lineCode: 'BS_TAX_RECEIVABLES', origin: 'standard' });
    expect(m.get('1309')).toEqual({ lineCode: 'BS_OTHER_RECEIVABLES', origin: 'standard' });
    // хэрэглэгчийн шинээр нэмсэн дэд данс ч стандарт эцгийнхээ мөрийг авна
    expect(m.get('1399')).toEqual({ lineCode: 'BS_OTHER_RECEIVABLES', origin: 'standard' });
  });

  it('an explicit setting on the account overrides the standard default for its code', () => {
    const m = resolveAccountLines([acc('1301', null, 'BS_OTHER_RECEIVABLES')], new Map([['1301', 'BS_TAX_RECEIVABLES']]));
    expect(m.get('1301')).toEqual({ lineCode: 'BS_OTHER_RECEIVABLES', origin: 'own' });
  });

  it('returns null for an account without any mapping in its chain, and survives a parent cycle', () => {
    const m = resolveAccountLines([acc('9900', null), acc('9901', '9900'), acc('A', 'B'), acc('B', 'A')], new Map());
    expect(m.get('9901')).toEqual({ lineCode: null, origin: null });
    expect(m.get('A')).toEqual({ lineCode: null, origin: null });
  });
});
