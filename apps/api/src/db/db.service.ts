import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { drizzle, NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool, types } from 'pg';
import * as schema from './schema';

// NUMERIC (oid 1700) -> string хэвээр (float болгохгүй). DATE (1082) -> 'YYYY-MM-DD' string.
types.setTypeParser(1700, (v) => v);
types.setTypeParser(1082, (v) => v);

export type Db = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

@Injectable()
export class DbService implements OnModuleDestroy {
  readonly pool = new Pool({ connectionString: process.env.DATABASE_URL });
  readonly db: Db = drizzle(this.pool, { schema });

  /**
   * Tenant-тэй бүх өгөгдлийн үйлдэл ЗААВАЛ үүгээр явна.
   * Transaction нээж `app.company_id`-г тохируулна — PostgreSQL RLS policy үүгээр шүүнэ.
   * Гэхдээ query бүрт `company_id`-аар шүүхээ мартахгүй (давхар хамгаалалт).
   */
  async withTenant<T>(companyId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`select set_config('app.company_id', ${companyId}, true)`);
      return fn(tx);
    });
  }

  async onModuleDestroy() {
    await this.pool.end();
  }
}
