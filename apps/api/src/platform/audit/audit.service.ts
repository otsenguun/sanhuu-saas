import { Injectable, Logger } from '@nestjs/common';
import type { Request } from 'express';
import { DbService } from '../../db/db.service';
import { auditLog } from '../../db/schema/platform';

/**
 * Audit мөр бичих ТОГТМОЛ interface (members, auth/mfa, interceptor ашиглана).
 * action: '<METHOD> <route pattern>' эсвэл @sanhuu/shared AuditAction.
 * meta-д нууц үг, token, код зэрэг нууц утга ХЭЗЭЭ Ч оруулахгүй.
 */
export interface AuditRecord {
  action: string;
  companyId?: string | null;
  userId?: string | null;
  method?: string | null;
  path?: string | null;
  entityId?: string | null;
  statusCode?: number | null;
  ip?: string | null;
  userAgent?: string | null;
  meta?: Record<string, unknown> | null;
}

const MAX_UA = 300;

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly dbs: DbService) {}

  /** Хэзээ ч throw хийхгүй — audit бичих алдаа үндсэн үйлдлийг унагаахгүй (log-д бичнэ). */
  async record(entry: AuditRecord): Promise<void> {
    try {
      await this.dbs.db.insert(auditLog).values({
        action: entry.action,
        companyId: entry.companyId ?? null,
        userId: entry.userId ?? null,
        method: entry.method ?? null,
        path: entry.path ?? null,
        entityId: entry.entityId ?? null,
        statusCode: entry.statusCode ?? null,
        ip: entry.ip ?? null,
        userAgent: entry.userAgent?.slice(0, MAX_UA) ?? null,
        meta: entry.meta ?? null,
      });
    } catch (err) {
      this.logger.error(`audit insert failed (${entry.action}): ${(err as Error)?.message ?? err}`);
    }
  }

  /** Request-ээс ip, user-agent */
  static requestInfo(req: Request): { ip: string | null; userAgent: string | null } {
    const ua = req.headers['user-agent'];
    return { ip: req.ip ?? req.socket?.remoteAddress ?? null, userAgent: typeof ua === 'string' ? ua : null };
  }
}
