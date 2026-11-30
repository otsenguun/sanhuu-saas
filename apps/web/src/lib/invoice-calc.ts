import Decimal from 'decimal.js';
import { sumMoney, type TaxRate, type VatTreatment } from '@sanhuu/shared';

/**
 * Нэхэмжлэхийн мөрийн дүнгийн тооцоо (форм болон mock backend хоёулаа ашиглана). Бүх тооцоо decimal.js-ээр, ROUND_HALF_UP.
 * Гэрээ: цэвэр = round(тоо × нэгжийн үнэ, 2); НӨАТ = round(цэвэр × хувь / 100, 2) — мөр бүрт тусад нь; толгойн дүн = мөрүүдийн нийлбэр.
 */

export const round2 = (v: Decimal.Value): Decimal => new Decimal(v).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

export type LineAmounts = { net: string; vat: string; total: string };

/** цэвэр = round(тоо × үнэ, 2); НӨАТ = round(цэвэр × хувь / 100, 2) — мөр бүрт тусад нь */
export function computeLineAmounts(quantity: string, unitPrice: string, ratePercent: Decimal.Value): LineAmounts {
  const net = round2(new Decimal(quantity || 0).times(unitPrice || 0));
  const vat = round2(net.times(ratePercent).div(100));
  return { net: net.toFixed(2), vat: vat.toFixed(2), total: net.plus(vat).toFixed(2) };
}

/** Огноонд хүчинтэй VAT хувь (effectiveFrom ≤ date хамгийн сүүлийнх). Олдохгүй бол null */
export function vatRateOn(rates: TaxRate[], date: string): string | null {
  const valid = rates.filter((r) => r.code === 'VAT' && r.effectiveFrom <= date).sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom));
  return valid[0]?.rate ?? null;
}

/** standard → огноонд хүчинтэй хувь; zero/exempt/none → "0.00" */
export function appliedVatRate(treatment: VatTreatment, standardRate: string | null): string {
  if (treatment !== 'standard') return '0.00';
  return new Decimal(standardRate ?? 0).toFixed(2);
}

export type CalcLine = { quantity: string; unitPrice: string; vatTreatment: VatTreatment };
export type CalcResult = { vatRate: string; net: string; vat: string; total: string };

export function computeLines(lines: CalcLine[], standardRate: string | null): { lines: CalcResult[]; net: string; vat: string; total: string } {
  const out = lines.map((l) => {
    const vatRate = appliedVatRate(l.vatTreatment, standardRate);
    return { vatRate, ...computeLineAmounts(l.quantity, l.unitPrice, vatRate) };
  });
  return {
    lines: out,
    net: sumMoney(out.map((l) => l.net)),
    vat: sumMoney(out.map((l) => l.vat)),
    total: sumMoney(out.map((l) => l.total)),
  };
}


/** Тулгалтад зөвшөөрөгдөх дээд дүн: баримтын тулгагдаагүй үлдэгдэл ба нэхэмжлэхийн үлдэгдлийн бага нь */
export function maxAllocation(unallocated: Decimal.Value, outstanding: Decimal.Value): string {
  const a = new Decimal(unallocated);
  const b = new Decimal(outstanding);
  return Decimal.max(0, Decimal.min(a, b)).toFixed(2);
}

