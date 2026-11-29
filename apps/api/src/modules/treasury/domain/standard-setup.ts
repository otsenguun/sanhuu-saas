import type { CashBankKind, CashDocType } from '@sanhuu/shared';

/** Компани үүсэхэд үүсэх анхдагч касс / харилцах (стандарт дансны төлөвлөгөөний кодоор) */
export interface DefaultCashBankAccount {
  kind: CashBankKind;
  name: string;
  accountCode: string;
}
export const DEFAULT_CASH_BANK_ACCOUNTS: DefaultCashBankAccount[] = [
  { kind: 'cash', name: 'Касс', accountCode: '1101' },
  { kind: 'bank', name: 'Харилцах', accountCode: '1103' },
];

export interface StandardTemplate {
  code: string;
  name: string;
  direction: CashDocType;
  counterAccountCode: string;
  requiresPartner: boolean;
}

/**
 * Стандарт гүйлгээний загварууд (posting rules) — `seed/mn-chart-of-accounts.json`-ийн кодоор.
 * ОР — мөнгө орох, ЗА — мөнгө гарах.
 */
export const STANDARD_TEMPLATES: StandardTemplate[] = [
  // Орлого
  { code: 'ОР01', name: 'Борлуулалтын орлого (бэлэн)', direction: 'receipt', counterAccountCode: '6101', requiresPartner: false },
  { code: 'ОР02', name: 'Авлага төлөгдсөн', direction: 'receipt', counterAccountCode: '1201', requiresPartner: true },
  { code: 'ОР03', name: 'Худалдан авагчаас авсан урьдчилгаа', direction: 'receipt', counterAccountCode: '3503', requiresPartner: true },
  { code: 'ОР04', name: 'Зээл авсан', direction: 'receipt', counterAccountCode: '3401', requiresPartner: false },
  { code: 'ОР05', name: 'Хувь нийлүүлсэн капитал', direction: 'receipt', counterAccountCode: '5101', requiresPartner: false },
  { code: 'ОР06', name: 'Бусад орлого', direction: 'receipt', counterAccountCode: '6209', requiresPartner: false },
  // Зарлага
  { code: 'ЗА01', name: 'Өглөг төлсөн', direction: 'payment', counterAccountCode: '3101', requiresPartner: true },
  { code: 'ЗА02', name: 'Цалин олгосон', direction: 'payment', counterAccountCode: '3201', requiresPartner: false },
  { code: 'ЗА03', name: 'НДШ төлсөн', direction: 'payment', counterAccountCode: '3202', requiresPartner: false },
  { code: 'ЗА04', name: 'ХХОАТ төлсөн', direction: 'payment', counterAccountCode: '3303', requiresPartner: false },
  { code: 'ЗА05', name: 'НӨАТ төлсөн', direction: 'payment', counterAccountCode: '3301', requiresPartner: false },
  { code: 'ЗА06', name: 'ААНОАТ төлсөн', direction: 'payment', counterAccountCode: '3302', requiresPartner: false },
  { code: 'ЗА07', name: 'Түрээсийн төлбөр', direction: 'payment', counterAccountCode: '7303', requiresPartner: false },
  { code: 'ЗА08', name: 'Банкны шимтгэл', direction: 'payment', counterAccountCode: '7313', requiresPartner: false },
  { code: 'ЗА09', name: 'Зээл төлсөн', direction: 'payment', counterAccountCode: '3401', requiresPartner: false },
  { code: 'ЗА10', name: 'Бусад зардал', direction: 'payment', counterAccountCode: '7319', requiresPartner: false },
];
