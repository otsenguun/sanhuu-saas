import type { PartnerLedger, AccountType, CashBankKind, CashDocType, NormalBalance, PartnerType } from '@sanhuu/shared';

/** Mock-д ашиглах дансны төлөвлөгөөний загвар (Монгол стандартад ойролцоо, хялбаршуулсан) */
export type AccountTemplate = {
  code: string;
  name: string;
  type: AccountType;
  isGroup?: boolean;
  parent?: string;
  normalBalance?: NormalBalance;
  partnerLedger?: PartnerLedger;
};

export const CHART_TEMPLATE: AccountTemplate[] = [
  // Хөрөнгө
  { code: '100', name: 'Эргэлтийн хөрөнгө', type: 'asset', isGroup: true },
  { code: '110', name: 'Мөнгө ба түүнтэй адилтгах хөрөнгө', type: 'asset', isGroup: true, parent: '100' },
  { code: '1101', name: 'Касс дахь мөнгө', type: 'asset', parent: '110' },
  { code: '1102', name: 'Харилцах данс — Хаан банк', type: 'asset', parent: '110' },
  { code: '1103', name: 'Харилцах данс — Голомт банк', type: 'asset', parent: '110' },
  { code: '120', name: 'Авлага', type: 'asset', isGroup: true, parent: '100' },
  { code: '1201', name: 'Дансны авлага', type: 'asset', parent: '120', partnerLedger: 'receivable' },
  { code: '1202', name: 'Ажилтнаас авах авлага', type: 'asset', parent: '120' },
  { code: '1203', name: 'НӨАТ-ын авлага', type: 'asset', parent: '120' },
  { code: '130', name: 'Бараа материал', type: 'asset', isGroup: true, parent: '100' },
  { code: '1301', name: 'Бараа', type: 'asset', parent: '130' },
  { code: '1302', name: 'Түүхий эд, материал', type: 'asset', parent: '130' },
  { code: '1401', name: 'Урьдчилж төлсөн зардал', type: 'asset', parent: '100' },
  { code: '200', name: 'Эргэлтийн бус хөрөнгө', type: 'asset', isGroup: true },
  { code: '210', name: 'Үндсэн хөрөнгө', type: 'asset', isGroup: true, parent: '200' },
  { code: '2101', name: 'Барилга, байгууламж', type: 'asset', parent: '210' },
  { code: '2102', name: 'Тээврийн хэрэгсэл', type: 'asset', parent: '210' },
  { code: '2103', name: 'Тавилга, эд хогшил', type: 'asset', parent: '210' },
  { code: '2104', name: 'Компьютер, дагалдах хэрэгсэл', type: 'asset', parent: '210' },
  { code: '2109', name: 'Хуримтлагдсан элэгдэл', type: 'asset', parent: '210', normalBalance: 'credit' },
  // Өр төлбөр
  { code: '300', name: 'Богино хугацаат өр төлбөр', type: 'liability', isGroup: true },
  { code: '3101', name: 'Дансны өглөг', type: 'liability', parent: '300', partnerLedger: 'payable' },
  { code: '3102', name: 'Цалингийн өглөг', type: 'liability', parent: '300' },
  { code: '311', name: 'Татварын өр', type: 'liability', isGroup: true, parent: '300' },
  { code: '3111', name: 'НӨАТ-ын өглөг', type: 'liability', parent: '311' },
  { code: '3112', name: 'ХХОАТ-ын өглөг', type: 'liability', parent: '311' },
  { code: '3113', name: 'НДШ-ийн өглөг', type: 'liability', parent: '311' },
  { code: '3114', name: 'ААНОАТ-ын өглөг', type: 'liability', parent: '311' },
  { code: '3201', name: 'Богино хугацаат зээл', type: 'liability', parent: '300' },
  { code: '400', name: 'Урт хугацаат өр төлбөр', type: 'liability', isGroup: true },
  { code: '4101', name: 'Урт хугацаат банкны зээл', type: 'liability', parent: '400' },
  // Эздийн өмч
  { code: '500', name: 'Эздийн өмч', type: 'equity', isGroup: true },
  { code: '5101', name: 'Хувь нийлүүлсэн капитал', type: 'equity', parent: '500' },
  { code: '5201', name: 'Хуримтлагдсан ашиг', type: 'equity', parent: '500' },
  // Орлого
  { code: '600', name: 'Орлого', type: 'revenue', isGroup: true },
  { code: '6101', name: 'Борлуулалтын орлого', type: 'revenue', parent: '600' },
  { code: '6102', name: 'Үйлчилгээний орлого', type: 'revenue', parent: '600' },
  { code: '6201', name: 'Бусад орлого', type: 'revenue', parent: '600' },
  // Зардал
  { code: '700', name: 'Зардал', type: 'expense', isGroup: true },
  { code: '7001', name: 'Борлуулсан бараа, үйлчилгээний өртөг', type: 'expense', parent: '700' },
  { code: '710', name: 'Ерөнхий ба удирдлагын зардал', type: 'expense', isGroup: true, parent: '700' },
  { code: '7101', name: 'Цалингийн зардал', type: 'expense', parent: '710' },
  { code: '7102', name: 'НДШ-ийн зардал', type: 'expense', parent: '710' },
  { code: '7103', name: 'Түрээсийн зардал', type: 'expense', parent: '710' },
  { code: '7104', name: 'Ашиглалтын зардал (цахилгаан, дулаан, ус)', type: 'expense', parent: '710' },
  { code: '7105', name: 'Холбоо, интернэтийн зардал', type: 'expense', parent: '710' },
  { code: '7106', name: 'Элэгдлийн зардал', type: 'expense', parent: '710' },
  { code: '7107', name: 'Бичиг хэргийн зардал', type: 'expense', parent: '710' },
  { code: '7201', name: 'Санхүүгийн зардал (зээлийн хүү)', type: 'expense', parent: '700' },
];

/** partner: харилцагчийн регистрийн дугаар (PARTNER_SEED-ээс) */
type SeedLine = [code: string, debit: string, credit: string, description?: string, partner?: string];

export type SeedEntry = {
  date: string;
  description: string;
  reference?: string;
  lines: SeedLine[];
  /** posted: батлана; draft: ноорог үлдэнэ */
  status: 'posted' | 'draft';
  /** Батласны дараа энэ огноогоор буцаана (сторно) */
  reverseOn?: string;
};

export const DEMO_ENTRIES: SeedEntry[] = [
  {
    date: '2026-01-05',
    description: 'Хувь нийлүүлсэн капитал банкинд орсон',
    reference: 'ХБ-0001',
    status: 'posted',
    lines: [
      ['1102', '50000000.00', '0.00'],
      ['5101', '0.00', '50000000.00'],
    ],
  },
  {
    date: '2026-01-10',
    description: 'Оффисын тавилга худалдан авсан',
    reference: 'НХ-0012',
    status: 'posted',
    lines: [
      ['2103', '4500000.00', '0.00'],
      ['1102', '0.00', '4500000.00'],
    ],
  },
  {
    date: '2026-01-15',
    description: 'Бараа зээлээр худалдан авсан (НӨАТ-тай)',
    reference: 'ҮТ-2026-015',
    status: 'posted',
    lines: [
      ['1301', '10000000.00', '0.00', 'Барааны өртөг'],
      ['1203', '1000000.00', '0.00', 'НӨАТ 10%'],
      ['3101', '0.00', '11000000.00', '"Номин Трейд" ХХК', '2012345'],
    ],
  },
  {
    date: '2026-02-03',
    description: 'Бараа бэлнээр борлуулсан',
    reference: 'КО-0003',
    status: 'posted',
    lines: [
      ['1101', '3300000.00', '0.00'],
      ['6101', '0.00', '3000000.00'],
      ['3111', '0.00', '300000.00', 'НӨАТ 10%'],
    ],
  },
  {
    date: '2026-02-03',
    description: 'Борлуулсан барааны өртөг',
    status: 'posted',
    lines: [
      ['7001', '1800000.00', '0.00'],
      ['1301', '0.00', '1800000.00'],
    ],
  },
  {
    date: '2026-02-28',
    description: '2-р сарын цалин бодолт',
    reference: 'ЦБ-02',
    status: 'posted',
    lines: [
      ['7101', '6000000.00', '0.00'],
      ['3112', '0.00', '540000.00', 'ХХОАТ'],
      ['3113', '0.00', '690000.00', 'НДШ (ажилтны)'],
      ['3102', '0.00', '4770000.00', 'Олгох цалин'],
    ],
  },
  {
    date: '2026-03-05',
    description: '3-р сарын оффисын түрээс төлсөн',
    reference: 'ЗБ-0031',
    status: 'posted',
    lines: [
      ['7103', '1250000.00', '0.00'],
      ['1102', '0.00', '1250000.00'],
    ],
  },
  {
    date: '2026-03-10',
    description: 'Интернэтийн төлбөр (буруу бичигдсэн)',
    reference: 'ЗБ-0034',
    status: 'posted',
    reverseOn: '2026-03-11',
    lines: [
      ['7105', '89900.50', '0.00'],
      ['1102', '0.00', '89900.50'],
    ],
  },
  {
    date: '2026-03-20',
    description: 'Цахилгаан, дулааны төлбөрийн нэхэмжлэх',
    status: 'draft',
    lines: [
      ['7104', '450000.00', '0.00'],
      ['3101', '0.00', '450000.00', undefined, '5098765'],
    ],
  },
  {
    date: '2026-11-10',
    description: 'Зөвлөх үйлчилгээ үзүүлсэн',
    reference: 'НЭХ-2026-118',
    status: 'posted',
    lines: [
      ['1201', '2200000.00', '0.00', undefined, '2765432'],
      ['6102', '0.00', '2000000.00'],
      ['3111', '0.00', '200000.00', 'НӨАТ 10%'],
    ],
  },
  {
    date: '2026-11-18',
    description: 'Харилцагчаас авлага орж ирсэн',
    reference: 'ХБ-0218',
    status: 'posted',
    lines: [
      ['1103', '1500000.00', '0.00'],
      ['1201', '0.00', '1500000.00', undefined, '2765432'],
    ],
  },
  {
    date: '2026-11-25',
    description: 'Бичиг хэргийн материал авсан',
    status: 'draft',
    lines: [
      ['7107', '125000.00', '0.00'],
      ['1101', '0.00', '125000.00'],
    ],
  },
];

/** Демо хэрэглэгч */
export const DEMO_USER = {
  email: 'demo@sanhuu.mn',
  password: 'demo1234',
  fullName: 'Бат-Эрдэнэ Дорж',
};

/* ------------------------------------------------------------------ */
/* Iteration 2: харилцагч, касс/харилцах, гүйлгээний загвар           */
/* ------------------------------------------------------------------ */

export type PartnerSeed = {
  type: PartnerType;
  name: string;
  registrationNumber: string;
  isVatPayer: boolean;
  isCustomer: boolean;
  isSupplier: boolean;
  phone?: string;
  email?: string;
  address?: string;
  note?: string;
  isActive?: boolean;
};

export const PARTNER_SEED: PartnerSeed[] = [
  {
    type: 'organization',
    name: 'Номин Трейд ХХК',
    registrationNumber: '2012345',
    isVatPayer: true,
    isCustomer: false,
    isSupplier: true,
    phone: '7011-2233',
    email: 'info@nomintrade.mn',
    address: 'Улаанбаатар, Сүхбаатар дүүрэг, 1-р хороо',
  },
  {
    type: 'organization',
    name: 'Говь Тэх ХХК',
    registrationNumber: '2765432',
    isVatPayer: true,
    isCustomer: true,
    isSupplier: false,
    phone: '7711-4455',
    address: 'Улаанбаатар, Хан-Уул дүүрэг, 15-р хороо',
  },
  {
    type: 'organization',
    name: 'Хангай Логистик ХХК',
    registrationNumber: '5098765',
    isVatPayer: false,
    isCustomer: true,
    isSupplier: true,
    phone: '9911-2233',
  },
  {
    type: 'individual',
    name: 'Ганзориг Батболд',
    registrationNumber: 'УБ90031512',
    isVatPayer: false,
    isCustomer: false,
    isSupplier: false,
    phone: '8811-5566',
    note: 'Ажилтан — тайлагнах мөнгө',
  },
  {
    type: 'organization',
    name: 'Эрдэнэ Сервис ХХК',
    registrationNumber: '6123987',
    isVatPayer: false,
    isCustomer: false,
    isSupplier: true,
    isActive: false,
    note: 'Гэрээ дууссан',
  },
];

/** Регистрээр хайх mock: татварын нээлттэй мэдээлэлд "бүртгэлтэй" байгууллагууд */
export const REGISTRY_SEED: Record<string, { name: string; isVatPayer: boolean; isCityTaxPayer: boolean }> = {
  '2012345': { name: 'Номин Трейд ХХК', isVatPayer: true, isCityTaxPayer: true },
  '2765432': { name: 'Говь Тэх ХХК', isVatPayer: true, isCityTaxPayer: true },
  '5098765': { name: 'Хангай Логистик ХХК', isVatPayer: false, isCityTaxPayer: false },
  '6011223': { name: 'Цэцэг Хүнс ХХК', isVatPayer: true, isCityTaxPayer: true },
};

export type CashAccountSeed = {
  kind: CashBankKind;
  name: string;
  accountCode: string;
  bankName?: string;
  bankAccountNumber?: string;
};

export const CASH_ACCOUNT_SEED: CashAccountSeed[] = [
  { kind: 'cash', name: 'Үндсэн касс', accountCode: '1101' },
  { kind: 'bank', name: 'Хаан банк — харилцах', accountCode: '1102', bankName: 'Хаан банк', bankAccountNumber: '5000123456' },
  { kind: 'bank', name: 'Голомт банк — харилцах', accountCode: '1103', bankName: 'Голомт банк', bankAccountNumber: '1105012345' },
];

export type TemplateSeed = {
  code: string;
  name: string;
  direction: CashDocType;
  counterCode: string;
  requiresPartner?: boolean;
};

/** Компани үүсэхэд автоматаар үүсэх стандарт гүйлгээний загварууд */
export const TEMPLATE_SEED: TemplateSeed[] = [
  { code: 'О01', name: 'Бараа борлуулалтын орлого', direction: 'receipt', counterCode: '6101' },
  { code: 'О02', name: 'Үйлчилгээний орлого', direction: 'receipt', counterCode: '6102' },
  { code: 'О03', name: 'Харилцагчаас авлага орсон', direction: 'receipt', counterCode: '1201', requiresPartner: true },
  { code: 'О04', name: 'Ажилтан тайлагнах мөнгө буцаасан', direction: 'receipt', counterCode: '1202', requiresPartner: true },
  { code: 'О05', name: 'Богино хугацаат зээл авсан', direction: 'receipt', counterCode: '3201' },
  { code: 'О06', name: 'Бусад орлого', direction: 'receipt', counterCode: '6201' },
  { code: 'З01', name: 'Нийлүүлэгчид өглөг төлсөн', direction: 'payment', counterCode: '3101', requiresPartner: true },
  { code: 'З02', name: 'Цалин олгосон', direction: 'payment', counterCode: '3102' },
  { code: 'З03', name: 'Түрээсийн төлбөр', direction: 'payment', counterCode: '7103' },
  { code: 'З04', name: 'Цахилгаан, дулаан, усны төлбөр', direction: 'payment', counterCode: '7104' },
  { code: 'З05', name: 'Холбоо, интернэтийн төлбөр', direction: 'payment', counterCode: '7105' },
  { code: 'З06', name: 'Бичиг хэргийн зардал', direction: 'payment', counterCode: '7107' },
  { code: 'З07', name: 'Ажилтанд тайлагнах мөнгө олгосон', direction: 'payment', counterCode: '1202', requiresPartner: true },
  { code: 'З08', name: 'НӨАТ төлсөн', direction: 'payment', counterCode: '3111' },
];

export type CashDocSeed = {
  type: CashDocType;
  /** CASH_ACCOUNT_SEED-ийн accountCode */
  account: string;
  date: string;
  template: string;
  amount: string;
  description: string;
  partner?: string;
  personName?: string;
  status: 'posted' | 'draft';
};

export const DEMO_CASH_DOCS: CashDocSeed[] = [
  {
    type: 'receipt',
    account: '1101',
    date: '2026-11-05',
    template: 'О01',
    amount: '1650000.00',
    description: 'Бараа бэлнээр борлуулсан',
    personName: 'Г. Сарантуяа',
    status: 'posted',
  },
  {
    type: 'payment',
    account: '1101',
    date: '2026-11-12',
    template: 'З06',
    amount: '85000.00',
    description: 'Бичиг хэргийн материал худалдан авсан',
    personName: 'Д. Отгонбаяр',
    status: 'posted',
  },
  {
    type: 'receipt',
    account: '1103',
    date: '2026-11-20',
    template: 'О03',
    amount: '500000.00',
    description: 'Авлагын төлбөр — НЭХ-2026-118',
    partner: '2765432',
    status: 'posted',
  },
  {
    type: 'payment',
    account: '1102',
    date: '2026-11-22',
    template: 'З01',
    amount: '3000000.00',
    description: 'Барааны өглөгийн хэсэгчилсэн төлбөр',
    partner: '2012345',
    status: 'posted',
  },
  {
    type: 'payment',
    account: '1101',
    date: '2026-11-26',
    template: 'З07',
    amount: '200000.00',
    description: 'Томилолтын тайлагнах мөнгө',
    partner: 'УБ90031512',
    personName: 'Г. Батболд',
    status: 'draft',
  },
];
