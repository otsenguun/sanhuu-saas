import { Injectable } from '@nestjs/common';
import type { AuditEntry, AuditLogQuery, Paginated } from '@sanhuu/shared';
import { and, desc, eq, gte, lt, or, sql, type SQL } from 'drizzle-orm';
import { DbService } from '../../db/db.service';
import { auditLog, users } from '../../db/schema/platform';
import { escapeLike } from './audit.helpers';

/** Улаанбаатар = UTC+8 (DST-гүй): өдрийн эхлэл ба дараагийн өдрийн эхлэл */
const UB_TZ = "'Asia/Ulaanbaatar'";

@Injectable()
export class AuditQueryService {
  constructor(private readonly dbs: DbService) {}

  async list(companyId: string, q: AuditLogQuery): Promise<Paginated<AuditEntry>> {
    const conds: (SQL | undefined)[] = [eq(auditLog.companyId, companyId)];
    // from/to — Улаанбаатарын календарийн өдөр, to-г оруулсан
    if (q.from) conds.push(gte(auditLog.createdAt, sql`(${q.from}::date)::timestamp at time zone ${sql.raw(UB_TZ)}`));
    if (q.to) {
      conds.push(lt(auditLog.createdAt, sql`((${q.to}::date + 1)::timestamp) at time zone ${sql.raw(UB_TZ)}`));
    }
    if (q.userId) conds.push(eq(auditLog.userId, q.userId));
    if (q.method) conds.push(eq(auditLog.method, q.method));
    if (q.search) {
      const like = `%${escapeLike(q.search)}%`;
      conds.push(or(sql`${auditLog.action} ilike ${like}`, sql`${auditLog.path} ilike ${like}`));
    }
    const where = and(...conds);

    const [{ n }] = await this.dbs.db.select({ n: sql<number>`count(*)::int` }).from(auditLog).where(where);
    const rows = await this.dbs.db
      .select({ a: auditLog, userName: users.fullName, userEmail: users.email })
      .from(auditLog)
      .leftJoin(users, eq(users.id, auditLog.userId))
      .where(where)
      .orderBy(desc(auditLog.id))
      .limit(q.pageSize)
      .offset((q.page - 1) * q.pageSize);

    return {
      items: rows.map(({ a, userName, userEmail }) => ({
        id: String(a.id),
        at: a.createdAt.toISOString(),
        userId: a.userId,
        userName: userName ?? null,
        userEmail: userEmail ?? null,
        action: a.action,
        method: a.method,
        path: a.path,
        entityId: a.entityId,
        statusCode: a.statusCode,
        ip: a.ip,
        meta: a.meta,
      })),
      total: n,
      page: q.page,
      pageSize: q.pageSize,
    };
  }
}
