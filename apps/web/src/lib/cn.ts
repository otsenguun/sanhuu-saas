import clsx, { type ClassValue } from 'clsx';

/**
 * clsx + хялбаршуулсан tailwind-merge: өргөн (w-*), өндөр (h-*), фонтын хэмжээ (text-xs…)
 * давхацвал хамгийн сүүлийнх нь үлдэнэ. Ингэснээр компонентын суурь класс (w-full, h-9)-ыг
 * className-аар (w-40, h-7) дарж болно.
 */
const TEXT_SIZE = /^text-(xs|sm|base|lg|xl|[2-9]xl|\[)/;

function conflictGroup(cls: string): string | null {
  const idx = cls.lastIndexOf(':');
  const variant = idx >= 0 ? cls.slice(0, idx + 1) : '';
  const util = idx >= 0 ? cls.slice(idx + 1) : cls;
  if (/^-?w-/.test(util)) return `${variant}w`;
  if (/^h-/.test(util)) return `${variant}h`;
  if (TEXT_SIZE.test(util)) return `${variant}text-size`;
  return null;
}

export function mergeClasses(classes: string): string {
  const list = classes.split(/\s+/).filter(Boolean);
  const seen = new Set<string>();
  const out: string[] = [];
  for (let i = list.length - 1; i >= 0; i--) {
    const group = conflictGroup(list[i]);
    if (group) {
      if (seen.has(group)) continue;
      seen.add(group);
    }
    out.push(list[i]);
  }
  return out.reverse().join(' ');
}

export const cn = (...inputs: ClassValue[]): string => mergeClasses(clsx(inputs));
