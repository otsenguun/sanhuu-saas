import type { CompanyRole, StatementLineDef } from '@sanhuu/shared';
import { getStandardChart } from '../ledger/setup/ledger-setup.service';
import type { LineDef } from './domain/definition';

/** Эхний үлдэгдэл оруулах/солих, дансны тайлангийн мөрийг өөрчлөх. Унших — компанийн бүх гишүүн. */
export const STATEMENTS_SETUP_ROLES: CompanyRole[] = ['owner', 'chief_accountant'];

/** Эхний үлдэгдлийн журналын бичилтийн тайлбар */
export const OPENING_ENTRY_DESCRIPTION = 'Эхний үлдэгдэл';

let standardLines: Map<string, string> | undefined;

/** Стандарт дансны төлөвлөгөөний seed-д заасан код → тайлангийн мөр (seed-д тодорхойлсон дансууд л) */
export function standardLineByCode(): ReadonlyMap<string, string> {
  standardLines ??= new Map(
    getStandardChart()
      .filter((a) => a.statementLine)
      .map((a) => [a.code, a.statementLine!] as const),
  );
  return standardLines;
}

export const toLineDefDto = (l: LineDef): StatementLineDef => ({
  code: l.code,
  ref: l.ref,
  name: l.name,
  statement: l.statement,
  kind: l.kind,
  level: l.level,
  nature: l.nature,
  section: l.section,
});
