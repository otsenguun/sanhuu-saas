import type { Account } from '@sanhuu/shared';

export type AccountNode = Account & { level: number; children: AccountNode[] };

export const compareCode = (a: { code: string }, b: { code: string }): number =>
  a.code < b.code ? -1 : a.code > b.code ? 1 : 0;

/** parentId-аар мод үүсгэнэ. Эцэг нь олдохгүй данс үндсэн түвшинд гарна. Ах дүүс code-оор эрэмбэлэгдэнэ. */
export function buildAccountTree(accounts: Account[]): AccountNode[] {
  const byId = new Map<string, AccountNode>();
  for (const a of accounts) byId.set(a.id, { ...a, level: 0, children: [] });
  const roots: AccountNode[] = [];
  for (const node of byId.values()) {
    const parent = node.parentId ? byId.get(node.parentId) : undefined;
    if (parent && parent.id !== node.id) parent.children.push(node);
    else roots.push(node);
  }
  const visit = (nodes: AccountNode[], level: number, seen: Set<string>) => {
    nodes.sort(compareCode);
    for (const n of nodes) {
      if (seen.has(n.id)) continue; // мөчлөгөөс хамгаална
      seen.add(n.id);
      n.level = level;
      visit(n.children, level + 1, seen);
    }
  };
  visit(roots, 0, new Set());
  return roots;
}

/** Модыг дэлгэсэн мөрүүд болгоно. `isExpanded` false бол хүүхдийг алгасна. */
export function flattenTree(
  roots: AccountNode[],
  isExpanded: (id: string) => boolean = () => true,
  include: (id: string) => boolean = () => true,
): AccountNode[] {
  const out: AccountNode[] = [];
  const walk = (nodes: AccountNode[]) => {
    for (const n of nodes) {
      if (!include(n.id)) continue;
      out.push(n);
      if (n.children.length > 0 && isExpanded(n.id)) walk(n.children);
    }
  };
  walk(roots);
  return out;
}

export function accountMatches(a: Pick<Account, 'code' | 'name'>, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return a.code.toLowerCase().startsWith(q) || a.name.toLowerCase().includes(q) || `${a.code} ${a.name}`.toLowerCase().includes(q);
}

/** Хайлтад таарсан данс + тэдгээрийн бүх эцэг дансны id */
export function searchWithAncestors(accounts: Account[], query: string): Set<string> {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const result = new Set<string>();
  for (const a of accounts) {
    if (!accountMatches(a, query)) continue;
    let cur: Account | undefined = a;
    while (cur && !result.has(cur.id)) {
      result.add(cur.id);
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }
  }
  return result;
}

/** Тухайн дансны бүх үр удам (өөрийг нь оруулахгүй) */
export function descendantIds(accounts: Account[], id: string): Set<string> {
  const children = new Map<string, string[]>();
  for (const a of accounts) {
    if (!a.parentId) continue;
    const list = children.get(a.parentId) ?? [];
    list.push(a.id);
    children.set(a.parentId, list);
  }
  const out = new Set<string>();
  const stack = [...(children.get(id) ?? [])];
  while (stack.length) {
    const cur = stack.pop()!;
    if (out.has(cur)) continue;
    out.add(cur);
    stack.push(...(children.get(cur) ?? []));
  }
  return out;
}

export function accountLabel(a: Pick<Account, 'code' | 'name'> | undefined): string {
  return a ? `${a.code} ${a.name}` : '';
}

/** Данс хайх: кодоор эхэлсэн нь эхэнд, дараа нь кодын дарааллаар */
export function searchAccounts(options: Account[], query: string, limit = 80): Account[] {
  const q = query.trim().toLowerCase();
  const matched = options.filter((a) => accountMatches(a, q));
  matched.sort((a, b) => {
    if (q) {
      const ap = a.code.toLowerCase().startsWith(q) ? 0 : 1;
      const bp = b.code.toLowerCase().startsWith(q) ? 0 : 1;
      if (ap !== bp) return ap - bp;
    }
    return compareCode(a, b);
  });
  return matched.slice(0, limit);
}

/** Гүйлгээ бичиж болох данс: бүлэг биш, идэвхтэй */
export const isPostableAccount = (a: Account | undefined): boolean => !!a && !a.isGroup && a.isActive;
