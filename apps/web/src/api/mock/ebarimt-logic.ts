import type { EbarimtSettings, Receipt, ReceiptType } from '@sanhuu/shared';

/** Тохиргоо байхгүй компанийн анхдагч утга (гэрээ: идэвхгүй) */
export const DEFAULT_EBARIMT_SETTINGS: EbarimtSettings = {
  enabled: false,
  merchantTin: '',
  districtCode: '',
  branchNo: '001',
  posNo: '001',
  posApiBaseUrl: 'http://localhost:7080',
  autoIssue: false,
  defaultClassificationCode: '0000000',
  defaultMeasureUnit: 'ш',
  updatedAt: null,
};

/** Идэвхтэй = буцаагдаагүй (failed ч нэхэмжлэхийг эзэлнэ — retry хийх ёстой) */
export const isActiveReceipt = (r: Pick<Receipt, 'status'>): boolean => r.status !== 'returned';

type BuyerPartner = { type: string; registrationNumber: string | null; isVatPayer: boolean };

/** B2B: ТТД (оролтоор эсвэл регистрээр) байгаа НӨАТ төлөгч байгууллага; үгүй бол B2C */
export function resolveBuyer(
  partner: BuyerPartner | undefined,
  customerTin?: string,
): { type: ReceiptType; customerTin: string | null } {
  const explicit = customerTin?.trim();
  if (explicit) return { type: 'B2B_RECEIPT', customerTin: explicit };
  if (partner && partner.type === 'organization' && partner.isVatPayer) {
    const digits = (partner.registrationNumber ?? '').trim();
    if (/^\d{7,14}$/.test(digits)) return { type: 'B2B_RECEIPT', customerTin: digits };
  }
  return { type: 'B2C_RECEIPT', customerTin: null };
}

export type PosResult =
  | { ok: true; ddtd: string; lottery: string | null; qrData: string }
  | { ok: false; error: string };

/**
 * PosAPI симуляци. PosAPI хаяг дотор "fail" агуулсан бол хүрэх боломжгүй мэт алдаа өгнө (retry/алдааны урсгалыг турших).
 * ДДТД, сугалаа нь дугаарлалтаас детерминистик гарна.
 */
export function simulatePos(settings: EbarimtSettings, type: ReceiptType, seq: number): PosResult {
  if (/fail/i.test(settings.posApiBaseUrl)) {
    return { ok: false, error: `PosAPI-д холбогдож чадсангүй (${settings.posApiBaseUrl})` };
  }
  const n = String(seq).padStart(6, '0');
  const ddtd = `${settings.merchantTin}${settings.districtCode}${settings.posNo.padStart(3, '0')}${n}`.padEnd(33, '0').slice(0, 33);
  const lottery = type === 'B2C_RECEIPT' ? `${String.fromCharCode(65 + (seq % 26))}${String.fromCharCode(65 + ((seq * 7) % 26))} ${String(seq * 7919 % 100000000).padStart(8, '0')}` : null;
  return { ok: true, ddtd, lottery, qrData: `${ddtd}|${settings.merchantTin}` };
}

/** Буцаалт зөвхөн issued, дахин оролдлого зөвхөн failed. null = зөвшөөрнө, үгүй бол 409-ийн мессеж */
export function returnBlocker(r: Pick<Receipt, 'status'>): string | null {
  return r.status === 'issued' ? null : 'Зөвхөн хэвлэсэн баримтыг буцаана';
}
export function retryBlocker(r: Pick<Receipt, 'status'>): string | null {
  return r.status === 'failed' ? null : 'Зөвхөн амжилтгүй баримтыг дахин илгээнэ';
}
