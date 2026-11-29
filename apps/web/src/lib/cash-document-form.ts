import Decimal from 'decimal.js';
import type { Account, CashBankAccount, CashDocType, CashDocument, CashDocumentInput, TransactionTemplate } from '@sanhuu/shared';
import { isPostableAccount } from './account-tree';
import { isValidIsoDate } from './dates';
import { parseMoneyInput } from './money-input';

/** Мөнгөн баримтын формын төлөв (дүн нь хэрэглэгчийн оруулсан string) */
export type CashDocDraft = {
  type: CashDocType;
  cashBankAccountId: string;
  date: string;
  templateId: string;
  counterAccountId: string;
  partnerId: string;
  /** Харилцагч сонгогчид харуулах нэр */
  partnerName: string;
  amount: string;
  description: string;
  personName: string;
};

export type CashDocDraftErrors = Partial<Record<keyof CashDocDraft, string>>;

export function draftFromDocument(doc: CashDocument | null, defaults: Partial<CashDocDraft> = {}): CashDocDraft {
  if (doc) {
    return {
      type: doc.type,
      cashBankAccountId: doc.cashBankAccountId,
      date: doc.date,
      templateId: doc.templateId ?? '',
      counterAccountId: doc.counterAccountId,
      partnerId: doc.partnerId ?? '',
      partnerName: doc.partnerName ?? '',
      amount: new Decimal(doc.amount).toFixed(2),
      description: doc.description,
      personName: doc.personName ?? '',
    };
  }
  return {
    type: 'receipt',
    cashBankAccountId: '',
    date: '',
    templateId: '',
    counterAccountId: '',
    partnerId: '',
    partnerName: '',
    amount: '',
    description: '',
    personName: '',
    ...defaults,
  };
}

/** Баримтын төрөлд тохирох идэвхтэй загварууд (сонгогдсон загвар идэвхгүй болсон ч жагсаалтад үлдэнэ) */
export function templatesForType(templates: TransactionTemplate[], type: CashDocType, selectedId?: string): TransactionTemplate[] {
  return templates.filter((t) => t.direction === type && (t.isActive || t.id === selectedId));
}

/**
 * Загвар сонгох: харьцсан дансыг загвараас бөглөнө. Гүйлгээний утга хоосон (эсвэл өмнөх загварын нэртэй ижил)
 * бол загварын нэрийг тавина — хэрэглэгчийн бичсэн утгыг дарахгүй. null бол загварыг арилгана (данс хэвээр).
 */
export function applyTemplate(
  draft: CashDocDraft,
  template: TransactionTemplate | null,
  previous?: TransactionTemplate | null,
): CashDocDraft {
  if (!template) return { ...draft, templateId: '' };
  const desc = draft.description.trim();
  const replaceDescription = !desc || (!!previous && desc === previous.name);
  return {
    ...draft,
    templateId: template.id,
    counterAccountId: template.counterAccountId,
    description: replaceDescription ? template.name : draft.description,
  };
}

/** Төрөл (Орлого/Зарлага) солиход чиглэл нь таарахгүй загвар, түүнээс бөглөгдсөн дансыг арилгана */
export function changeDocType(draft: CashDocDraft, type: CashDocType, templates: TransactionTemplate[]): CashDocDraft {
  if (draft.type === type) return draft;
  const tpl = templates.find((t) => t.id === draft.templateId);
  if (!tpl || tpl.direction === type) return { ...draft, type };
  return {
    ...draft,
    type,
    templateId: '',
    counterAccountId: draft.counterAccountId === tpl.counterAccountId ? '' : draft.counterAccountId,
    description: draft.description.trim() === tpl.name ? '' : draft.description,
  };
}

export const isPartnerRequired = (draft: CashDocDraft, templates: TransactionTemplate[]): boolean =>
  !!templates.find((t) => t.id === draft.templateId)?.requiresPartner;

/** Гэрээний дүрмээр формыг шалгана (сервер мөн шалгана) */
export function validateCashDocDraft(
  draft: CashDocDraft,
  ctx: { templates: TransactionTemplate[]; accounts: Account[]; cashAccounts: CashBankAccount[] },
): CashDocDraftErrors {
  const errors: CashDocDraftErrors = {};
  const cashAcc = ctx.cashAccounts.find((a) => a.id === draft.cashBankAccountId);
  if (!draft.cashBankAccountId) errors.cashBankAccountId = 'Касс / харилцах данс сонгоно уу';
  else if (!cashAcc) errors.cashBankAccountId = 'Данс олдсонгүй';
  else if (!cashAcc.isActive) errors.cashBankAccountId = 'Энэ данс идэвхгүй байна';

  if (!isValidIsoDate(draft.date)) errors.date = 'Огноо буруу байна';

  const tpl = draft.templateId ? ctx.templates.find((t) => t.id === draft.templateId) : undefined;
  if (draft.templateId && !tpl) errors.templateId = 'Загвар олдсонгүй';
  else if (tpl && tpl.direction !== draft.type) errors.templateId = 'Загвар баримтын төрөлтэй таарахгүй байна';

  const counter = ctx.accounts.find((a) => a.id === draft.counterAccountId);
  if (!draft.counterAccountId) errors.counterAccountId = 'Харьцсан данс сонгоно уу';
  else if (!isPostableAccount(counter)) errors.counterAccountId = 'Энэ данс руу гүйлгээ бичих боломжгүй (бүлэг эсвэл идэвхгүй)';
  else if (cashAcc && counter?.id === cashAcc.accountId) errors.counterAccountId = 'Касс / харилцахын данстай ижил байж болохгүй';

  if (tpl?.requiresPartner && !draft.partnerId) errors.partnerId = 'Энэ загварт харилцагч заавал сонгоно';

  if (!parseMoneyInput(draft.amount).gt(0)) errors.amount = 'Дүн 0-ээс их байна';

  if (!draft.description.trim()) errors.description = 'Гүйлгээний утга оруулна уу';
  else if (draft.description.length > 500) errors.description = 'Хамгийн ихдээ 500 тэмдэгт';
  if (draft.personName.length > 200) errors.personName = 'Хамгийн ихдээ 200 тэмдэгт';
  return errors;
}

export function toCashDocumentInput(draft: CashDocDraft): CashDocumentInput {
  const personName = draft.personName.trim();
  return {
    type: draft.type,
    cashBankAccountId: draft.cashBankAccountId,
    date: draft.date,
    templateId: draft.templateId || null,
    counterAccountId: draft.counterAccountId,
    partnerId: draft.partnerId || null,
    amount: parseMoneyInput(draft.amount).toFixed(2),
    description: draft.description.trim(),
    personName: personName || null,
  };
}

/** "Үндсэн касс" → тэр чигээр; "Хаан банк" → "Хаан банк (Харилцах)" (нэрэнд төрөл нь байхгүй бол) */
export function cashAccountLabel(a: Pick<CashBankAccount, 'name' | 'kind'>): string {
  const kind = a.kind === 'cash' ? 'Касс' : 'Харилцах';
  return a.name.toLowerCase().includes(kind.toLowerCase()) ? a.name : `${a.name} (${kind})`;
}
