import { sql } from 'drizzle-orm';
import { StatementsModule } from '../../src/modules/statements/statements.module';
import { type Client, createLedgerTestApp, type LedgerTestContext } from '../ledger/ledger-test-app';

/**
 * Statements e2e суурь: ledger-ийн test harness (хуурамч guard, компани үүсгэх, цэвэрлэх) + StatementsModule,
 * өөрийн `sanhuu_statements_test` DB (RLS идэвхтэй sanhuu_app role). Override: TEST_DATABASE_URL.
 */
export async function createStatementsTestApp(): Promise<LedgerTestContext> {
  process.env.TEST_DATABASE_URL ??= 'postgres://sanhuu_app:sanhuu_app_dev@localhost:5432/sanhuu_statements_test';
  return createLedgerTestApp({ imports: [StatementsModule] });
}

/** Эхний үлдэгдлийн мөр */
export const ol = (accountId: string, debit: string, credit: string, partnerId?: string) => ({
  accountId,
  debit,
  credit,
  ...(partnerId ? { partnerId } : {}),
});

/** Ноорог үүсгээд батлана; батлагдсан бичилтийг буцаана */
export async function postEntry(api: Client, date: string, lines: object[], description = 'Тест бичилт') {
  const d = await api.post('/ledger/journal-entries', { date, description, lines }).expect(201);
  const p = await api.post(`/ledger/journal-entries/${d.body.id}/post`).expect(200);
  return p.body as { id: string; number: string; status: string };
}

/** Компанийн эхний үлдэгдлийн (source='opening') бичилтүүдийн тоо: идэвхтэй / нийт */
export async function openingEntryCounts(ctx: LedgerTestContext, companyId: string): Promise<{ active: number; total: number }> {
  const res = await ctx.db.withTenant(companyId, (tx) =>
    tx.execute(sql`
      select count(*) filter (where status = 'posted' and reversal_of_id is null)::int as active, count(*)::int as total
        from ledger.journal_entries where company_id = ${companyId} and source = 'opening'`),
  );
  const row = res.rows[0] as { active: number; total: number };
  return { active: row.active, total: row.total };
}

export interface StatementRowDto {
  code: string;
  ref: string;
  name: string;
  kind: string;
  level: number;
  current: string | null;
  comparative: string | null;
}

/** Тайлангийн мөрийн [current, comparative] */
export const amounts = (body: { rows: StatementRowDto[] }, code: string): [string | null, string | null] => {
  const r = body.rows.find((x) => x.code === code);
  if (!r) throw new Error(`No statement row ${code}`);
  return [r.current, r.comparative];
};
