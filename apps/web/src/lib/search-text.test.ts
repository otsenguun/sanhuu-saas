import { describe, expect, it } from 'vitest';
import { prepareFields, scoreFields, searchKey } from './search-text';

describe('searchKey', () => {
  it('maps Cyrillic and common Latin transliterations to the same key', () => {
    const same = (...xs: string[]) => expect(new Set(xs.map(searchKey)).size).toBe(1);
    same('касс орлого', 'kass orlogo', 'KASS ORLOGO');
    same('хөрөнгө', 'khurungu', 'hurungu', 'horongo', 'xorongo');
    same('цалин', 'tsalin', 'calin');
    same('нэхэмжлэх', 'nehemjleh', 'nekhemjlekh');
    same('өглөг', 'uglug', 'oglog', 'qglqg');
    same('журнал', 'jurnal', 'zhurnal', 'journal');
    same('гүйлгээ баланс', 'guilgee balans', 'guilge balans', 'gyilgee balans');
    same('тайлант үе', 'tailant uye', 'tailant ue');
    same('Ерөнхий дэвтэр', 'yerunhii devter', 'erunhii devter');
    same('үндсэн', 'undsen', 'yndsen');
    same('тайлан', 'tailan', 'taylan');
    same('ялгаа', 'yalgaa', 'ialga');
  });
  it('drops punctuation and collapses whitespace', () => {
    expect(searchKey('  НӨАТ-ын   бүртгэл ')).toBe('nuat in burtgel');
    expect(searchKey('')).toBe('');
  });
});

describe('scoreFields', () => {
  const fields = prepareFields([
    { text: 'Кассын дэвтэр', weight: 3 },
    { text: 'cash book', weight: 2 },
    { text: 'Мөнгөн хөрөнгө', weight: 1 },
  ]);
  it('requires every query word to match somewhere', () => {
    expect(scoreFields('kass devter', fields)).toBeGreaterThan(0);
    expect(scoreFields('cash', fields)).toBeGreaterThan(0);
    expect(scoreFields('mungun', fields)).toBeGreaterThan(0);
    expect(scoreFields('kass tsalin', fields)).toBe(0);
    expect(scoreFields('', fields)).toBe(0);
  });
  it('ranks label prefix above keyword and context matches', () => {
    expect(scoreFields('kas', fields)).toBeGreaterThan(scoreFields('cash', fields));
    expect(scoreFields('cash', fields)).toBeGreaterThan(scoreFields('mungun', fields));
  });
});
