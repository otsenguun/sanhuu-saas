import { HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import { and, eq, type SQL, sql } from 'drizzle-orm';
import { AuditAction } from '@sanhuu/shared';
import { DbService } from '../../db/db.service';
import { auditLog } from '../../db/schema/platform';
import { authThrottleConfig } from '../platform.config';

/**
 * Нэвтрэлт/бүртгэлийн brute-force хамгаалалт. Тусдаа хүснэгт/Redis-гүй: audit_log-д аль хэдийн бичигддэг
 * `auth.login_failed` / `auth.register` мөрүүдийг тоолно (restart, олон instance-д ч зөв ажиллана).
 *  - Нэг имэйл рүү: windowMinutes дотор maxFailsPerEmail буруу оролдлого → 429
 *  - Нэг IP-ээс:    windowMinutes дотор maxFailsPerIp буруу оролдлого (credential stuffing) → 429
 *  - Нэг IP-ээс:    1 цагт maxRegistersPerIpPerHour бүртгэл → 429
 * Хаагдсан оролдлогыг тоолохгүй (audit-д бичихгүй) — хязгаарт хүрэхэд л зогсоно, цонх гулсаж нээгдэнэ.
 * IP зөв байхын тулд proxy-ийн ард TRUST_PROXY тохируулна (main.ts).
 */
@Injectable()
export class AuthThrottleService {
  private readonly logger = new Logger(AuthThrottleService.name);

  constructor(private readonly dbs: DbService) {}

  /** Нууц үг шалгахаас ӨМНӨ дуудна */
  async assertLoginAllowed(email: string, ip: string | null): Promise<void> {
    const cfg = authThrottleConfig();
    if (Number.isFinite(cfg.maxFailsPerEmail)) {
      const wait = await this.waitMinutes(
        AuditAction.loginFailed,
        sql`${auditLog.meta}->>'email' = ${email}`,
        cfg.windowMinutes,
        cfg.maxFailsPerEmail,
      );
      if (wait !== null)
        this.reject(
          'email',
          wait,
          `Энэ бүртгэлд олон удаа буруу нэвтрэх оролдлого хийгдлээ.`,
        );
    }
    if (ip && Number.isFinite(cfg.maxFailsPerIp)) {
      const wait = await this.waitMinutes(
        AuditAction.loginFailed,
        eq(auditLog.ip, ip),
        cfg.windowMinutes,
        cfg.maxFailsPerIp,
      );
      if (wait !== null)
        this.reject(
          'ip',
          wait,
          'Таны сүлжээнээс олон удаа буруу нэвтрэх оролдлого хийгдлээ.',
        );
    }
  }

  async assertRegisterAllowed(ip: string | null): Promise<void> {
    const cfg = authThrottleConfig();
    if (!ip || !Number.isFinite(cfg.maxRegistersPerIpPerHour)) return;
    const wait = await this.waitMinutes(
      AuditAction.register,
      eq(auditLog.ip, ip),
      60,
      cfg.maxRegistersPerIpPerHour,
    );
    if (wait !== null)
      this.reject(
        'register',
        wait,
        'Таны сүлжээнээс хэт олон бүртгэл үүсгэлээ.',
      );
  }

  /** Нууц үг сэргээх хүсэлтийг бусад бүхнээс ӨМНӨ шалгана (`auth.password_reset_requested` мөрүүдийг тоолно) */
  async assertResetAllowed(email: string, ip: string | null): Promise<void> {
    const cfg = authThrottleConfig();
    if (Number.isFinite(cfg.maxResetPerEmailPerHour)) {
      const wait = await this.waitMinutes(
        AuditAction.passwordResetRequested,
        sql`${auditLog.meta}->>'email' = ${email}`,
        60,
        cfg.maxResetPerEmailPerHour,
      );
      if (wait !== null) this.reject('reset-email', wait, 'Энэ имэйлд олон удаа сэргээх хүсэлт илгээгдлээ.');
    }
    if (ip && Number.isFinite(cfg.maxResetPerIpPerHour)) {
      const wait = await this.waitMinutes(
        AuditAction.passwordResetRequested,
        eq(auditLog.ip, ip),
        60,
        cfg.maxResetPerIpPerHour,
      );
      if (wait !== null) this.reject('reset-ip', wait, 'Таны сүлжээнээс олон удаа сэргээх хүсэлт илгээгдлээ.');
    }
  }

  /** Хязгаарт хүрсэн бол дахин оролдох хүртэлх минут (>= 1), үгүй бол null */
  private async waitMinutes(
    action: string,
    cond: SQL,
    windowMinutes: number,
    max: number,
  ): Promise<number | null> {
    const interval = sql`make_interval(mins => ${windowMinutes})`;
    const [r] = await this.dbs.db
      .select({
        n: sql<number>`count(*)::int`,
        // Хамгийн хуучин мөр цонхноос гарах хүртэл (тэгвэл тоо max-аас доош орно)
        wait: sql<
          number | null
        >`ceil(extract(epoch from (min(${auditLog.createdAt}) + ${interval} - now())) / 60)::int`,
      })
      .from(auditLog)
      // action-ийг литерал болгоно: partial index-ийн predicate-тэй таарч ашиглагдана (зөвхөн дотоод тогтмол утга)
      .where(
        and(
          sql`${auditLog.action} = ${sql.raw(`'${action.replace(/'/g, "''")}'`)}`,
          sql`${auditLog.createdAt} > now() - ${interval}`,
          cond,
        ),
      );
    if (!r || r.n < max) return null;
    return Math.max(1, r.wait ?? windowMinutes);
  }

  private reject(kind: string, minutes: number, reason: string): never {
    this.logger.warn(`auth throttled (${kind}), retry in ${minutes} min`);
    throw new HttpException(
      `${reason} ${minutes} минутын дараа дахин оролдоно уу.`,
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
