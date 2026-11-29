import { detectPartnerType, formatPartnerCode, isValidRegNo, normalizeRegNo } from './regno';

describe('formatPartnerCode', () => {
  it('formats Х-{5 digits} (Cyrillic Х)', () => {
    expect(formatPartnerCode(1)).toBe('Х-00001');
    expect(formatPartnerCode(123)).toBe('Х-00123');
    expect(formatPartnerCode(99999)).toBe('Х-99999');
    expect(formatPartnerCode(1).charCodeAt(0)).toBe(0x0425);
  });

  it('keeps growing past 5 digits', () => {
    expect(formatPartnerCode(100000)).toBe('Х-100000');
  });

  it('rejects invalid sequences', () => {
    expect(() => formatPartnerCode(0)).toThrow();
    expect(() => formatPartnerCode(-1)).toThrow();
    expect(() => formatPartnerCode(1.5)).toThrow();
  });
});

describe('normalizeRegNo', () => {
  it('trims and upper-cases (incl. Cyrillic)', () => {
    expect(normalizeRegNo('  уб12345678 ')).toBe('УБ12345678');
    expect(normalizeRegNo('өү12345678')).toBe('ӨҮ12345678');
    expect(normalizeRegNo(' 1234567 ')).toBe('1234567');
  });

  it('maps empty / missing to null', () => {
    expect(normalizeRegNo('')).toBeNull();
    expect(normalizeRegNo('   ')).toBeNull();
    expect(normalizeRegNo(null)).toBeNull();
    expect(normalizeRegNo(undefined)).toBeNull();
  });
});

describe('isValidRegNo', () => {
  it('organization: exactly 7 digits', () => {
    expect(isValidRegNo('organization', '1234567')).toBe(true);
    expect(isValidRegNo('organization', '123456')).toBe(false);
    expect(isValidRegNo('organization', '12345678')).toBe(false);
    expect(isValidRegNo('organization', 'УБ12345678')).toBe(false);
  });

  it('individual: 2 Cyrillic capitals + 8 digits', () => {
    expect(isValidRegNo('individual', 'УБ12345678')).toBe(true);
    expect(isValidRegNo('individual', 'ЁӨ12345678')).toBe(true);
    expect(isValidRegNo('individual', 'UB12345678')).toBe(false);
    expect(isValidRegNo('individual', 'УБ1234567')).toBe(false);
    expect(isValidRegNo('individual', '1234567')).toBe(false);
  });

  it('allows partners without a registration number', () => {
    expect(isValidRegNo('organization', null)).toBe(true);
    expect(isValidRegNo('individual', null)).toBe(true);
  });
});

describe('detectPartnerType', () => {
  it('detects by shape', () => {
    expect(detectPartnerType('1234567')).toBe('organization');
    expect(detectPartnerType('УБ12345678')).toBe('individual');
    expect(detectPartnerType('12345')).toBeNull();
    expect(detectPartnerType('уб12345678')).toBeNull();
  });
});
