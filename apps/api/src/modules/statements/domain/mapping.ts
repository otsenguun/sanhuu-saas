import type { MappingOrigin } from '@sanhuu/shared';

export interface MappingAccount {
  id: string;
  code: string;
  parentId: string | null;
  /** accounts.statement_line (дансанд шууд тохируулсан) */
  statementLine: string | null;
}

export interface ResolvedMapping {
  lineCode: string | null;
  origin: MappingOrigin | null;
}

/**
 * Данс бүрийн тайлангийн мөрийг тодорхойлно. Данснаас эхлэн эцэг рүү өгсөж, түвшин бүрт:
 *   1) дансанд тохируулсан `statementLine` (own — тухайн данс, inherited — өвөг данс),
 *   2) эс бөгөөс стандарт дансны төлөвлөгөөний seed-д тухайн КОДонд заасан мөр (standard).
 * (2) нь statement_line багана нэмэгдэхээс өмнө үүссэн компанийн дансыг backfill-гүйгээр зөв холбоно —
 * seed-ээр үүссэн компанид (1) ба (2) ижил үр дүн өгнө.
 * Олдохгүй бол { lineCode: null, origin: null } — тайланд орохгүй, анхааруулгад гарна.
 */
export function resolveAccountLines(
  accounts: MappingAccount[],
  standardByCode: ReadonlyMap<string, string>,
): Map<string, ResolvedMapping> {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const out = new Map<string, ResolvedMapping>();
  for (const a of accounts) {
    let result: ResolvedMapping = { lineCode: null, origin: null };
    let cursor: MappingAccount | undefined = a;
    for (let depth = 0; cursor && depth <= accounts.length; depth++) {
      if (cursor.statementLine) {
        result = { lineCode: cursor.statementLine, origin: depth === 0 ? 'own' : 'inherited' };
        break;
      }
      const std = standardByCode.get(cursor.code);
      if (std) {
        result = { lineCode: std, origin: 'standard' };
        break;
      }
      cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
    }
    out.set(a.id, result);
  }
  return out;
}
