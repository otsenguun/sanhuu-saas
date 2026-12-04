import type { ComponentType } from 'react';
import { Plus } from 'lucide-react';
import type { CompanyRole } from '@sanhuu/shared';
import { canWriteInvoicing, canWriteTreasury } from '@/lib/permissions';
import { prepareFields, scoreFields, type PreparedField } from '@/lib/search-text';
import { MODULE_GROUPS, type Visible } from './modules';

/**
 * Quick search (⌘K)-ийн үйлдлүүд.
 *
 * - Хуудаснууд `MODULE_GROUPS`-ээс автоматаар үүснэ: цэсэнд шинэ хуудас нэмэхэд энд юу ч нэмэх шаардлагагүй.
 *   Нэмэлт нэршлийг цэсний `keywords`-д бичнэ.
 * - Шинэ баримт үүсгэх г.м. үйлдлийг `CREATE_ACTIONS`-д нэг мөрөөр нэмнэ.
 * - `visible` нь backend-ийн эрхтэй (… _WRITE_ROLES) таарах ёстой — эрхгүй хэрэглэгчид харагдахгүй.
 */
export type CommandSection = 'create' | 'page';

export type Command = {
  id: string;
  label: string;
  to: string;
  section: CommandSection;
  /** Байршил: "Мөнгөн хөрөнгө › Мөнгөн баримт" */
  context?: string;
  keywords?: string[];
  icon?: ComponentType<{ className?: string }>;
  visible?: Visible;
};

export const COMMAND_SECTION_LABEL: Record<CommandSection, string> = { create: 'Үүсгэх', page: 'Хуудас' };

export const CREATE_ACTIONS: Command[] = [
  {
    id: 'create:cash-receipt',
    label: 'Орлогын мөнгөн баримт',
    to: '/treasury/documents/new?type=receipt',
    context: 'Мөнгөн хөрөнгө',
    keywords: ['касс орлого', 'харилцах орлого', 'банк', 'cash receipt', 'ордер'],
    visible: canWriteTreasury,
  },
  {
    id: 'create:cash-payment',
    label: 'Зарлагын мөнгөн баримт',
    to: '/treasury/documents/new?type=payment',
    context: 'Мөнгөн хөрөнгө',
    keywords: ['касс зарлага', 'харилцах зарлага', 'банк', 'cash payment', 'ордер', 'төлбөр'],
    visible: canWriteTreasury,
  },
  {
    id: 'create:sales-invoice',
    label: 'Борлуулалтын нэхэмжлэх',
    to: '/sales/invoices/new',
    context: 'Авлага',
    keywords: ['sales invoice', 'нэхэмжлэл', 'борлуулалт'],
    visible: canWriteInvoicing,
  },
  {
    id: 'create:purchase-invoice',
    label: 'Худалдан авалтын нэхэмжлэх',
    to: '/purchases/invoices/new',
    context: 'Өглөг',
    keywords: ['purchase invoice', 'bill', 'нэхэмжлэл'],
    visible: canWriteInvoicing,
  },
  {
    id: 'create:inventory-receipt',
    label: 'Барааны орлогын баримт',
    to: '/inventory/documents/new?type=receipt',
    context: 'Бараа материал',
    keywords: ['goods receipt', 'бараа орлого', 'падаан'],
    visible: canWriteInvoicing,
  },
  {
    id: 'create:inventory-issue',
    label: 'Барааны зарлагын баримт',
    to: '/inventory/documents/new?type=issue',
    context: 'Бараа материал',
    keywords: ['goods issue', 'бараа зарлага', 'падаан'],
    visible: canWriteInvoicing,
  },
  {
    id: 'create:inventory-transfer',
    label: 'Барааны шилжүүлэг',
    to: '/inventory/documents/new?type=transfer',
    context: 'Бараа материал',
    keywords: ['stock transfer', 'агуулах хооронд'],
    visible: canWriteInvoicing,
  },
  {
    id: 'create:inventory-adjustment',
    label: 'Тооллого',
    to: '/inventory/documents/new?type=adjustment',
    context: 'Бараа материал',
    keywords: ['stock count', 'inventory count', 'тооллогын акт'],
    visible: canWriteInvoicing,
  },
  {
    id: 'create:fixed-asset',
    label: 'Үндсэн хөрөнгө',
    to: '/fixed-assets/assets/new',
    context: 'Үндсэн хөрөнгө',
    keywords: ['fixed asset', 'хөрөнгө бүртгэх'],
    visible: canWriteInvoicing,
  },
  {
    id: 'create:journal-entry',
    label: 'Журналын бичилт',
    to: '/journal/new',
    context: 'Ерөнхий журнал',
    keywords: ['journal entry', 'гар бичилт', 'гүйлгээ'],
    visible: canWriteInvoicing,
  },
].map((c) => ({
  ...c,
  section: 'create' as const,
  icon: Plus,
  // "шинэ", "new", "үүсгэх" гэж хайхад бүх үүсгэх үйлдэл гарна
  keywords: [...c.keywords, 'шинэ', 'үүсгэх', 'нэмэх', 'new', 'create'],
}));

/** Цэсний бүх хуудсыг (модуль, таб, дэд таб) command болгоно. Эрх: эцэг таб ба өөрийн `visible` хоёулаа. */
export function pageCommands(): Command[] {
  const out: Command[] = [];
  const seen = new Set<string>();
  const add = (c: Command) => {
    if (seen.has(c.to)) return;
    seen.add(c.to);
    out.push(c);
  };
  for (const group of MODULE_GROUPS) {
    for (const mod of group.modules) {
      if (mod.to) add({ id: `page:${mod.to}`, label: mod.label, to: mod.to, section: 'page', icon: mod.icon, keywords: mod.keywords });
      for (const tab of mod.tabs) {
        const tabKeywords = [...(mod.keywords ?? []), ...(tab.keywords ?? [])];
        if (tab.to) {
          add({ id: `page:${tab.to}`, label: tab.label, to: tab.to, section: 'page', context: mod.label, icon: mod.icon, keywords: tabKeywords, visible: tab.visible });
        }
        for (const leaf of tab.children ?? []) {
          const tabVisible = tab.visible;
          const leafVisible = leaf.visible;
          add({
            id: `page:${leaf.to}`,
            label: leaf.label,
            to: leaf.to,
            section: 'page',
            context: `${mod.label} › ${tab.label}`,
            icon: mod.icon,
            keywords: [...tabKeywords, ...(leaf.keywords ?? [])],
            visible: tabVisible || leafVisible ? (r) => (!tabVisible || tabVisible(r)) && (!leafVisible || leafVisible(r)) : undefined,
          });
        }
      }
    }
  }
  return out;
}

export const ALL_COMMANDS: Command[] = [...CREATE_ACTIONS, ...pageCommands()];

export function visibleCommands(role: CompanyRole | undefined, commands: Command[] = ALL_COMMANDS): Command[] {
  return commands.filter((c) => !c.visible || c.visible(role));
}

const prepared = new WeakMap<Command, PreparedField[]>();
function fieldsOf(c: Command): PreparedField[] {
  let f = prepared.get(c);
  if (!f) {
    // Эхний талбар нь нэр байх ёстой (scoreFields нэрийн эхлэлд нэмэлт оноо өгнө)
    f = prepareFields([
      { text: c.label, weight: 3 },
      { text: (c.keywords ?? []).join(' '), weight: 2 },
      { text: c.context ?? '', weight: 1 },
    ]);
    prepared.set(c, f);
  }
  return f;
}

/** Асуулгаар шүүж, оноогоор эрэмбэлнэ (тэнцвэл үүсгэх үйлдэл эхэнд, дараа нь анхны дараалал). */
export function searchCommands(query: string, commands: Command[]): Command[] {
  return commands
    .map((c, i) => ({ c, i, score: scoreFields(query, fieldsOf(c)) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map((x) => x.c);
}
