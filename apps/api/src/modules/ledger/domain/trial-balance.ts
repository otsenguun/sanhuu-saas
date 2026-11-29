import Decimal from 'decimal.js';
import { dec, fmt, netToSides, ZERO } from './money';

export interface TbAccount {
  id: string;
  code: string;
  name: string;
  parentId: string | null;
  isGroup: boolean;
}

/** Нэг дансны нийт (gross) дүн: эхний үлдэгдлийн өмнөх Дт/Кт, тайлант хугацааны Дт/Кт гүйлгээ */
export interface RawSums {
  openingDebit: Decimal.Value;
  openingCredit: Decimal.Value;
  periodDebit: Decimal.Value;
  periodCredit: Decimal.Value;
}

export interface BalanceCols {
  openingDebit: string;
  openingCredit: string;
  periodDebit: string;
  periodCredit: string;
  closingDebit: string;
  closingCredit: string;
}

export interface TbRow extends BalanceCols {
  accountId: string;
  code: string;
  name: string;
  isGroup: boolean;
  level: number;
}

interface Agg {
  od: Decimal;
  oc: Decimal;
  pd: Decimal;
  pc: Decimal;
}

const zeroAgg = (): Agg => ({ od: ZERO, oc: ZERO, pd: ZERO, pc: ZERO });
const addAgg = (a: Agg, b: Agg): Agg => ({ od: a.od.plus(b.od), oc: a.oc.plus(b.oc), pd: a.pd.plus(b.pd), pc: a.pc.plus(b.pc) });

function toCols(a: Agg): BalanceCols {
  const opening = netToSides(a.od, a.oc);
  const closing = netToSides(a.od.plus(a.pd), a.oc.plus(a.pc));
  return {
    openingDebit: opening.debit,
    openingCredit: opening.credit,
    periodDebit: fmt(a.pd),
    periodCredit: fmt(a.pc),
    closingDebit: closing.debit,
    closingCredit: closing.credit,
  };
}

export const isZeroRow = (c: BalanceCols) =>
  [c.openingDebit, c.openingCredit, c.periodDebit, c.periodCredit, c.closingDebit, c.closingCredit].every((v) =>
    dec(v).isZero(),
  );

const byCode = (a: TbAccount, b: TbAccount) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0);

/**
 * Гүйлгээ баланс угсрах:
 *  - Эхний / эцсийн үлдэгдэл: цэвэр дүнгээр байгалийн талд нь (Дт илүү → *Debit, үгүй бол *Credit).
 *  - Тайлант хугацааны гүйлгээ: Дт, Кт эргэлтийг тус тусад нь (gross) — Монголын гүйлгээ балансын стандарт хэлбэр.
 *    Эцсийн үлдэгдэл = эхний үлдэгдэл + Дт гүйлгээ − Кт гүйлгээ.
 *  - Бүлэг данс: доорх бүх дансны дүнг эцэг рүү нэгтгэнэ; level = гүн (язгуур = 0).
 *  - Мөрийн дараалал: модоор (DFS), ах дүүс кодоороо эрэмбэлэгдэнэ (шаталсан кодтой бол код дарааллаар).
 *  - Бүх утга нь 0 дансыг орхино, гэхдээ 0 биш дансны өвөг бол үлдээнэ.
 *  - totals = зөвхөн бүлэг биш (leaf) мөрүүдийн нийлбэр.
 */
export function buildTrialBalance(
  accounts: TbAccount[],
  sums: Map<string, RawSums>,
): { rows: TbRow[]; totals: BalanceCols } {
  const ids = new Set(accounts.map((a) => a.id));
  const children = new Map<string | null, TbAccount[]>();
  for (const a of accounts) {
    const key = a.parentId && ids.has(a.parentId) ? a.parentId : null;
    const list = children.get(key) ?? [];
    list.push(a);
    children.set(key, list);
  }
  for (const list of children.values()) list.sort(byCode);

  const rows: TbRow[] = [];
  const visited = new Set<string>();

  /** Дэд модыг боловсруулна: нэгтгэсэн дүн, харуулах мөр байгаа эсэхийг буцаана */
  const visit = (a: TbAccount, level: number): { agg: Agg; shown: boolean } => {
    if (visited.has(a.id)) throw new Error(`Account hierarchy cycle at ${a.code}`);
    visited.add(a.id);

    const own = sums.get(a.id);
    let agg: Agg = own
      ? { od: dec(own.openingDebit), oc: dec(own.openingCredit), pd: dec(own.periodDebit), pc: dec(own.periodCredit) }
      : zeroAgg();

    const placeholder = rows.length;
    rows.push(undefined as unknown as TbRow); // эцгийн мөрийг хүүхдүүдээс нь өмнө байрлуулна
    let childShown = false;
    for (const child of children.get(a.id) ?? []) {
      const r = visit(child, level + 1);
      agg = addAgg(agg, r.agg);
      childShown ||= r.shown;
    }

    const cols = toCols(agg);
    const shown = childShown || !isZeroRow(cols);
    if (shown) {
      rows[placeholder] = { accountId: a.id, code: a.code, name: a.name, isGroup: a.isGroup, level, ...cols };
    } else {
      rows.length = placeholder; // энэ дэд модноос харуулах мөр алга
    }
    return { agg, shown };
  };

  for (const root of children.get(null) ?? []) visit(root, 0);

  const totals = rows
    .filter((r) => !r.isGroup)
    .reduce(
      (t, r) => ({
        openingDebit: t.openingDebit.plus(r.openingDebit),
        openingCredit: t.openingCredit.plus(r.openingCredit),
        periodDebit: t.periodDebit.plus(r.periodDebit),
        periodCredit: t.periodCredit.plus(r.periodCredit),
        closingDebit: t.closingDebit.plus(r.closingDebit),
        closingCredit: t.closingCredit.plus(r.closingCredit),
      }),
      {
        openingDebit: ZERO,
        openingCredit: ZERO,
        periodDebit: ZERO,
        periodCredit: ZERO,
        closingDebit: ZERO,
        closingCredit: ZERO,
      },
    );

  return {
    rows,
    totals: {
      openingDebit: fmt(totals.openingDebit),
      openingCredit: fmt(totals.openingCredit),
      periodDebit: fmt(totals.periodDebit),
      periodCredit: fmt(totals.periodCredit),
      closingDebit: fmt(totals.closingDebit),
      closingCredit: fmt(totals.closingCredit),
    },
  };
}
