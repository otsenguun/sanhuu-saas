import type { PitBracket, PitCreditBracket } from '@sanhuu/shared';

export interface StatutoryParameterSeed {
  effectiveFrom: string;
  minimumWage: string;
  ndshCeilingMultiplier: number;
  employeeNdshRate: string;
  employerNdshRate: string;
  pitBrackets: PitBracket[];
  pitCredits: PitCreditBracket[];
  unverified: boolean;
  note: string;
}

/**
 * ТАМААГЛАЛ — бүх утгыг НДЕГ, ТЕГ, Хөдөлмөр нийгмийн хамгааллын яамны албан ёсны эх сурвалжаар баталгаажуулна.
 * 2026-12 сард хийсэн вэб хайлтаар: хөдөлмөрийн хөлсний доод хэмжээ 792,000₮ (2026-01 байдлаар), НДШ ногдуулах дээд хэмжээ
 * = доод хэмжээ × 10 гэдэг нь баталгаажсан. Шимтгэлийн хувь (11.5% / 12.5%), ХХОАТ-ын шатлал, хөнгөлөлтийн дүн
 * БАТАЛГААЖААГҮЙ (санах ойн утга). Хууль өөрчлөгдөхөд шинэ effectiveFrom-той мөр НЭМНЭ (хуучныг засахгүй).
 * Seed нь зөвхөн байхгүй мөрийг нэмнэ (апп role-д statutory_parameters нь зөвхөн select/insert).
 */
export const STATUTORY_PARAMETER_SEEDS: StatutoryParameterSeed[] = [
  {
    effectiveFrom: '2025-01-01',
    minimumWage: '792000.00',
    ndshCeilingMultiplier: 10,
    employeeNdshRate: '11.5',
    employerNdshRate: '12.5',
    pitBrackets: [
      { upTo: '10000000.00', rate: '10' },
      { upTo: '15000000.00', rate: '15' },
      { upTo: null, rate: '20' },
    ],
    pitCredits: [
      { upTo: '500000.00', credit: '20000.00' },
      { upTo: '1000000.00', credit: '18000.00' },
      { upTo: '1500000.00', credit: '16000.00' },
      { upTo: '2000000.00', credit: '14000.00' },
      { upTo: '2500000.00', credit: '12000.00' },
      { upTo: '3000000.00', credit: '10000.00' },
      { upTo: null, credit: '0.00' },
    ],
    unverified: true,
    note: 'Баталгаажаагүй: НДШ-ийн хувь, ХХОАТ-ын шатлал ба хөнгөлөлтийг албан ёсны эх сурвалжаар шалгана',
  },
];
