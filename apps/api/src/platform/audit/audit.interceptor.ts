import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import type { Request, Response } from 'express';
import { type Observable, mergeMap } from 'rxjs';
import type { AuthUser, CompanyContext } from '../auth/tenant';
import { isMutatingMethod, normalizeRoutePattern, pickEntityId, stripQuery } from './audit.helpers';
import { AuditService } from './audit.service';

type TenantRequest = Request & { user?: AuthUser; company?: CompanyContext };

/**
 * Компанийн хүрээний (req.company тохируулагдсан) амжилттай POST/PUT/PATCH/DELETE хүсэлтийг бичнэ.
 * Guard-ууд interceptor-оос өмнө ажилладаг тул req.company энд бэлэн. Алдаатай хүсэлт mergeMap-д хүрэхгүй.
 * Request body ХЭЗЭЭ Ч хадгалахгүй. Insert-ийг хариу буцахаас өмнө хүлээнэ (AuditService.record throw хийхгүй).
 */
@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(private readonly audit: AuditService) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (ctx.getType() !== 'http') return next.handle();
    const http = ctx.switchToHttp();
    const req = http.getRequest<TenantRequest>();
    if (!isMutatingMethod(req.method) || !req.company) return next.handle();
    const res = http.getResponse<Response>();

    return next.handle().pipe(
      mergeMap(async (body) => {
        const method = req.method.toUpperCase();
        const path = stripQuery(req.originalUrl ?? req.url);
        const pattern = normalizeRoutePattern(req.route?.path, path);
        // Nest статусыг хариу илгээхдээ тавьдаг тул @HttpCode / default-ыг өөрсдөө тооцно
        const declared = Reflect.getMetadata('__httpCode__', ctx.getHandler()) as number | undefined;
        const statusCode = declared ?? (method === 'POST' ? 201 : res.statusCode || 200);
        await this.audit.record({
          action: `${method} ${pattern}`,
          companyId: req.company!.id,
          userId: req.user?.id ?? null,
          method,
          path,
          entityId: pickEntityId(req.params, body),
          statusCode,
          ...AuditService.requestInfo(req),
        });
        return body;
      }),
    );
  }
}
