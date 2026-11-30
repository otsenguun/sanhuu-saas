import { isProduction } from '../../../platform/platform.config';

/**
 * PosAPI хаягийн allow-list (SSRF хамгаалалт). Компани PosAPI хаягаа өөрөө оруулдаг тул сервер маань
 * дурын дотоод хаяг (metadata endpoint, DB, admin панел г.м.) руу хүсэлт илгээхээс сэргийлнэ.
 *
 * EBARIMT_POSAPI_ALLOWED_HOSTS — таслалаар тусгаарласан жагсаалт:
 *   `host:port`  — яг тэр host + port (port-гүй URL бол http=80, https=443)
 *   `host`       — тэр host, дурын port
 *   `*.domain`   — domain-ийн дэд host-ууд (domain өөрөө биш)
 *   `*`          — бүгдийг зөвшөөрөх (зөвхөн хөгжүүлэлтэд)
 * Тохируулаагүй үед: production-д юуг ч зөвшөөрөхгүй, бусад орчинд бүгдийг зөвшөөрнө.
 */
export const POSAPI_ALLOWED_HOSTS_ENV = 'EBARIMT_POSAPI_ALLOWED_HOSTS';

export const POSAPI_URL_NOT_ALLOWED =
  'Энэ PosAPI хаягийг зөвшөөрөөгүй байна — системийн админд хандаж зөвшөөрөгдсөн хаягийн жагсаалтад нэмүүлнэ үү';

function parseRules(raw: string | undefined): string[] | null {
  if (raw === undefined || raw.trim() === '') return isProduction() ? [] : null;
  return raw
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

function defaultPort(protocol: string): string {
  return protocol === 'https:' ? '443' : '80';
}

/** URL зөвшөөрөгдсөн эсэх. `rawRules` — тестэд env-ийг орлуулах. */
export function isPosApiUrlAllowed(url: string, rawRules: string | undefined = process.env[POSAPI_ALLOWED_HOSTS_ENV]): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  if (u.username || u.password) return false;
  const rules = parseRules(rawRules);
  if (rules === null) return true;
  const host = u.hostname.toLowerCase();
  const port = u.port || defaultPort(u.protocol);
  return rules.some((rule) => {
    if (rule === '*') return true;
    if (rule.startsWith('*.')) return host.endsWith(rule.slice(1)) && host.length > rule.length - 1;
    // IPv6: "[::1]:7080"
    const m = /^(\[[^\]]+\]|[^:]+)(?::(\d+))?$/.exec(rule);
    if (!m) return false;
    return m[1] === host && (m[2] === undefined || m[2] === port);
  });
}
