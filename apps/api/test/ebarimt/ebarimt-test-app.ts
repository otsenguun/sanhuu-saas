import { sql } from 'drizzle-orm';
import { EbarimtModule } from '../../src/modules/ebarimt/ebarimt.module';
import { PosApiClient, PosApiError, type PosReceiptPayload, TinLookupClient } from '../../src/modules/ebarimt/posapi/posapi.client';
import { InvoicingModule } from '../../src/modules/invoicing/invoicing.module';
import { TreasuryModule } from '../../src/modules/treasury/treasury.module';
import { destroyInvoicingTestApp } from '../invoicing/invoicing-test-app';
import { createLedgerTestApp, type LedgerTestContext } from '../ledger/ledger-test-app';

/** Хуурамч PosAPI: бодит endpoint дуудахгүй. `failNext` / `failReturn` тохируулж алдаа дуурайна. */
export class FakePosApi {
  created: PosReceiptPayload[] = [];
  returned: { id: string; date: string }[] = [];
  failCreate: string | null = null;
  failReturn: string | null = null;
  failInfo = false;
  sendDataCalls = 0;
  private seq = 0;

  reset(): void {
    this.created = [];
    this.returned = [];
    this.failCreate = null;
    this.failReturn = null;
    this.failInfo = false;
    this.sendDataCalls = 0;
  }

  install(client: PosApiClient): void {
    client.createReceipt = async (_cfg, payload) => {
      if (this.failCreate) throw new PosApiError(this.failCreate);
      this.created.push(payload);
      this.seq += 1;
      return {
        id: `DDTD${String(this.seq).padStart(8, '0')}`,
        lottery: 'AB 12345678',
        qrData: 'qr-data',
        status: 'SUCCESS',
        message: null,
        date: '2026-03-15 10:00:00',
      };
    };
    client.returnReceipt = async (_cfg, input) => {
      if (this.failReturn) throw new PosApiError(this.failReturn);
      this.returned.push(input);
    };
    client.getInfo = async () => {
      if (this.failInfo) throw new PosApiError('PosAPI үйлчилгээнд холбогдож чадсангүй');
      return { operatorName: 'Тест ХХК', operatorTin: '1234567', lastSentDate: '2026-03-15 09:00:00', leftLotteries: 42 };
    };
    client.sendData = async () => {
      this.sendDataCalls += 1;
      return { success: true, message: null };
    };
  }
}

export interface EbarimtTestContext extends LedgerTestContext {
  pos: FakePosApi;
  /** регистр → ТТД; байхгүй бол null */
  tinMap: Map<string, string>;
}

export async function createEbarimtTestApp(): Promise<EbarimtTestContext> {
  process.env.TEST_DATABASE_URL ??= 'postgres://sanhuu_app:sanhuu_app_dev@localhost:5432/sanhuu_ebarimt_test';
  const ctx = await createLedgerTestApp({ imports: [TreasuryModule, InvoicingModule, EbarimtModule] });
  const pos = new FakePosApi();
  pos.install(ctx.app.get(PosApiClient));
  const tinMap = new Map<string, string>();
  ctx.app.get(TinLookupClient).resolve = async (regNo) => tinMap.get(regNo) ?? null;
  return Object.assign(ctx, { pos, tinMap });
}

export async function destroyEbarimtTestApp(ctx: EbarimtTestContext | undefined): Promise<void> {
  if (!ctx) return;
  for (const id of ctx.companies) {
    await ctx.db.withTenant(id, async (tx) => {
      await tx.execute(sql`delete from ebarimt.receipts where company_id = ${id}`);
      await tx.execute(sql`delete from ebarimt.ebarimt_settings where company_id = ${id}`);
    });
  }
  await destroyInvoicingTestApp(ctx);
}
