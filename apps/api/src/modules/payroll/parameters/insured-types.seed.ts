/**
 * Даатгуулагчийн төрлийн код — эх сурвалж: НДЕГ «Ажил олгогчийн нийгмийн даатгалын шимтгэл төлөлтийн тайланд бүртгэх
 * даатгуулагчийн төрлийн код» (Баянзүрх дүүргийн НДХ-ийн нийтэлсэн баримт, 2025-10-13). Хувь (%) нь
 * ажил олгогч / даатгуулагч. Хүснэгтийн «Нийт» баганатай тулгасан (ҮОМШӨ 0.5–2.5 нэмэгдэнэ):
 *   01001 24.0–26.0, 02001 22.8, 22001/22021 19.3–21.3, 22011/22031/70011 2.3–4.3, 23001 24.0–26.0, 24001 7.0–9.0, 40001 21.0.
 * Одоогоор цалин хөлс (ЦХТАО)-өөс тооцдог кодууд л. ХХД (доод хэмжээнээс, жишээ нь жирэмсний амралт)-ийн кодууд дараа.
 * Хувь өөрчлөгдвөл шинэ effectiveFrom-той мөр НЭМНЭ (хуучныг засахгүй).
 */
export interface InsuredTypeSeed {
  code: string;
  name: string;
  base: 'wage' | 'minimum_wage';
  pension: [string, string];
  benefit: [string, string];
  unemployment: [string, string];
  health: [string, string];
  accident: boolean;
}

const Z: [string, string] = ['0', '0'];
const PENSION: [string, string] = ['8.5', '8.5'];
const BENEFIT: [string, string] = ['1.0', '0.8'];
const UNEMPLOYMENT: [string, string] = ['0.5', '0.2'];
const HEALTH: [string, string] = ['2.0', '2.0'];

export const INSURED_TYPES_EFFECTIVE_FROM = '2025-01-01';
export const INSURED_TYPES_SOURCE = 'НДЕГ, даатгуулагчийн төрлийн код (2025-10-13)';

export const INSURED_TYPE_SEEDS: InsuredTypeSeed[] = [
  {
    code: '01001',
    name: 'Хөдөлмөрийн гэрээний дагуу ажиллаж байгаа үндсэн ажилтан',
    base: 'wage',
    pension: PENSION,
    benefit: BENEFIT,
    unemployment: UNEMPLOYMENT,
    health: HEALTH,
    accident: true,
  },
  {
    code: '02001',
    name: 'Иргэний хуульд заасан ажил гүйцэтгэх, хөлсөөр ажиллах болон бусад гэрээгээр ажиллагч',
    base: 'wage',
    pension: PENSION,
    benefit: BENEFIT,
    unemployment: Z,
    health: HEALTH,
    accident: false,
  },
  {
    code: '22001',
    name: 'Өндөр насны тэтгэвэр тогтоолгосон ажилтан (тэтгэврийн даатгалын шимтгэл төлнө)',
    base: 'wage',
    pension: PENSION,
    benefit: BENEFIT,
    unemployment: Z,
    health: Z,
    accident: true,
  },
  {
    code: '22011',
    name: 'Өндөр насны тэтгэвэр тогтоолгосон ажилтан (тэтгэврийн даатгалын шимтгэл төлөхгүй)',
    base: 'wage',
    pension: Z,
    benefit: BENEFIT,
    unemployment: Z,
    health: Z,
    accident: true,
  },
  {
    code: '22021',
    name: 'Цэргийн алба хаасны тэтгэвэр тогтоолгосон ажилтан (тэтгэврийн даатгалын шимтгэл төлнө)',
    base: 'wage',
    pension: PENSION,
    benefit: BENEFIT,
    unemployment: Z,
    health: Z,
    accident: true,
  },
  {
    code: '22031',
    name: 'Цэргийн алба хаасны тэтгэвэр тогтоолгосон ажилтан (тэтгэврийн даатгалын шимтгэл төлөхгүй)',
    base: 'wage',
    pension: Z,
    benefit: BENEFIT,
    unemployment: Z,
    health: Z,
    accident: true,
  },
  {
    code: '23001',
    name: 'Эрх бүхий байгууллагаас сертификат аваагүй БНСУ-ын иргэн',
    base: 'wage',
    pension: PENSION,
    benefit: BENEFIT,
    unemployment: UNEMPLOYMENT,
    health: HEALTH,
    accident: true,
  },
  {
    code: '24001',
    name: 'Эрх бүхий байгууллагаас сертификат авсан БНСУ-ын иргэн',
    base: 'wage',
    pension: Z,
    benefit: BENEFIT,
    unemployment: UNEMPLOYMENT,
    health: HEALTH,
    accident: true,
  },
  {
    code: '40001',
    name: 'Үндсэн ажлаас гадуур зэрэгцсэн хөдөлмөрийн гэрээгээр ажиллаж байгаа ажилтан',
    base: 'wage',
    pension: PENSION,
    benefit: Z,
    unemployment: Z,
    health: HEALTH,
    accident: false,
  },
  {
    code: '70011',
    name: 'Хөдөлмөрийн чадвар алдсаны тэтгэвэр тогтоолгосон ажилтан (тэтгэврийн даатгалын шимтгэл төлөхгүй)',
    base: 'wage',
    pension: Z,
    benefit: BENEFIT,
    unemployment: Z,
    health: Z,
    accident: true,
  },
];
