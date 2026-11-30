const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const GLOBAL_PREFIX = '/api';

export function isMutatingMethod(method: string): boolean {
  return MUTATING.has(method.toUpperCase());
}

/** Route pattern-ийг үргэлж '/api/...' гэж эхлүүлнэ (глобал prefix route.path-д орсон эсэхээс үл хамаарна) */
export function normalizeRoutePattern(routePath: string | undefined, fallbackPath: string): string {
  const p = routePath && typeof routePath === 'string' ? routePath : fallbackPath;
  const withSlash = p.startsWith('/') ? p : `/${p}`;
  if (withSlash === GLOBAL_PREFIX || withSlash.startsWith(`${GLOBAL_PREFIX}/`)) return withSlash;
  return `${GLOBAL_PREFIX}${withSlash}`;
}

/** Query-гүй зам */
export function stripQuery(url: string): string {
  const i = url.indexOf('?');
  return i === -1 ? url : url.slice(0, i);
}

/** `%`, `_`, `\` тэмдэгтийг ILIKE-д шууд утгаар нь хайхаар escape хийнэ */
export function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/** entityId = params.id ?? params.userId ?? хариуны body.id (string бол) */
export function pickEntityId(params: Record<string, unknown> | undefined, body: unknown): string | null {
  const fromParams = params?.id ?? params?.userId;
  if (typeof fromParams === 'string' && fromParams) return fromParams;
  if (body && typeof body === 'object' && 'id' in body) {
    const id = (body as { id: unknown }).id;
    if (typeof id === 'string' && id) return id;
  }
  return null;
}
