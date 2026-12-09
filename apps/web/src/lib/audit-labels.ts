import { AuditAction, InvoiceKindPath } from '@sanhuu/shared';

/** Тусгай (AuditAction) үйлдлүүдийн монгол нэр */
export const AUDIT_ACTION_LABELS: Record<AuditAction, string> = {
  [AuditAction.register]: 'Бүртгүүлсэн',
  [AuditAction.passwordResetRequested]: 'Нууц үг сэргээх хүсэлт',
  [AuditAction.passwordReset]: 'Нууц үг сэргээсэн',
  [AuditAction.passwordChanged]: 'Нууц үг сольсон',
  [AuditAction.loginSuccess]: 'Нэвтэрсэн',
  [AuditAction.loginFailed]: 'Нэвтрэх оролдлого амжилтгүй',
  [AuditAction.mfaChallengeFailed]: '2FA код буруу',
  [AuditAction.adminExtend]: 'Админ: захиалга сунгасан',
  [AuditAction.adminChangePlan]: 'Админ: багц сольсон',
  [AuditAction.adminManualPayment]: 'Админ: гараар төлбөр бүртгэсэн',
  [AuditAction.adminUserDeactivate]: 'Админ: хэрэглэгч идэвхгүй болгосон',
  [AuditAction.adminUserActivate]: 'Админ: хэрэглэгч идэвхжүүлсэн',
  [AuditAction.adminUserResetMfa]: 'Админ: 2FA цуцалсан',
  [AuditAction.mfaEnabled]: '2FA идэвхжүүлсэн',
  [AuditAction.mfaDisabled]: '2FA идэвхгүй болгосон',
  [AuditAction.mfaRecoveryCodesRegenerated]: 'Сэргээх код шинэчилсэн',
  [AuditAction.mfaRecoveryCodeUsed]: 'Сэргээх код ашигласан',
  [AuditAction.invitationAccepted]: 'Урилга хүлээн авсан',
};

const SALES = `/api/invoicing/${InvoiceKindPath.sales}`;
const PURCHASE = `/api/invoicing/${InvoiceKindPath.purchase}`;

function invoiceRoutes(base: string, noun: string): Record<string, string> {
  return {
    [`POST ${base}`]: `${noun} үүсгэсэн`,
    [`PUT ${base}/:id`]: `${noun} зассан`,
    [`DELETE ${base}/:id`]: `${noun} устгасан`,
    [`POST ${base}/:id/post`]: `${noun} батласан`,
    [`POST ${base}/:id/cancel`]: `${noun} цуцалсан`,
  };
}

/** Route pattern ('<METHOD> /api/<path>') -> монгол нэр. Backend controller-уудтай нийцүүлсэн. */
export const AUDIT_ROUTE_LABELS: Record<string, string> = {
  ...invoiceRoutes(SALES, 'Борлуулалтын нэхэмжлэх'),
  ...invoiceRoutes(PURCHASE, 'Худалдан авалтын нэхэмжлэх'),
  'PUT /api/invoicing/settings': 'Борлуулалтын тохиргоо шинэчилсэн',
  'POST /api/invoicing/allocations': 'Төлбөрийн тулгалт хийсэн',
  'DELETE /api/invoicing/allocations/:id': 'Төлбөрийн тулгалт устгасан',
  'POST /api/ledger/accounts': 'Данс үүсгэсэн',
  'PATCH /api/ledger/accounts/:id': 'Данс зассан',
  'POST /api/ledger/journal-entries': 'Журналын бичилт үүсгэсэн',
  'PUT /api/ledger/journal-entries/:id': 'Журналын бичилт зассан',
  'DELETE /api/ledger/journal-entries/:id': 'Журналын бичилт устгасан',
  'POST /api/ledger/journal-entries/:id/post': 'Журналын бичилт батласан',
  'POST /api/ledger/journal-entries/:id/reverse': 'Журналын бичилт сторнолсон',
  'POST /api/ledger/periods/years': 'Тайлант жил нээсэн',
  'POST /api/ledger/periods/:id/close': 'Тайлант үе хаасан',
  'POST /api/ledger/periods/:id/reopen': 'Тайлант үе дахин нээсэн',
  'POST /api/partners': 'Харилцагч үүсгэсэн',
  'PATCH /api/partners/:id': 'Харилцагч зассан',
  'POST /api/treasury/accounts': 'Касс/харилцах данс үүсгэсэн',
  'PATCH /api/treasury/accounts/:id': 'Касс/харилцах данс зассан',
  'POST /api/treasury/documents': 'Мөнгөн баримт үүсгэсэн',
  'PUT /api/treasury/documents/:id': 'Мөнгөн баримт зассан',
  'DELETE /api/treasury/documents/:id': 'Мөнгөн баримт устгасан',
  'POST /api/treasury/documents/:id/post': 'Мөнгөн баримт батласан',
  'POST /api/treasury/documents/:id/cancel': 'Мөнгөн баримт цуцалсан',
  'POST /api/treasury/templates': 'Гүйлгээний загвар үүсгэсэн',
  'PATCH /api/treasury/templates/:id': 'Гүйлгээний загвар зассан',
  'POST /api/treasury/transfers': 'Шилжүүлэг хийсэн',
  'POST /api/treasury/transfers/:entryId/reverse': 'Шилжүүлэг буцаасан',
  'PUT /api/statements/opening-balances': 'Эхний үлдэгдэл хадгалсан',
  'PUT /api/statements/account-mapping/:accountId': 'Дансны тайлангийн мөр тохируулсан',
  'PUT /api/ebarimt/settings': 'e-barimt тохиргоо шинэчилсэн',
  'POST /api/ebarimt/receipts': 'e-barimt баримт олгосон',
  'POST /api/ebarimt/receipts/:id/return': 'e-barimt баримт буцаасан',
  'POST /api/ebarimt/receipts/:id/retry': 'e-barimt баримт дахин илгээсэн',
  'POST /api/ebarimt/send-data': 'e-barimt өгөгдөл илгээсэн',
  'POST /api/billing/checkout': 'Захиалгын төлбөр эхлүүлсэн',
  'POST /api/companies': 'Компани үүсгэсэн',
  'POST /api/members/invitations': 'Гишүүн урьсан',
  'DELETE /api/members/invitations/:id': 'Урилга цуцалсан',
  'PATCH /api/members/:userId': 'Гишүүний эрх өөрчилсөн',
  'DELETE /api/members/:userId': 'Гишүүн хасагдсан',
};

/** Action мөрийг монгол нэрээр сольно; танихгүй бол анхны мөрийг буцаана */
export function auditActionLabel(action: string): string {
  const special = (AUDIT_ACTION_LABELS as Record<string, string>)[action];
  return special ?? AUDIT_ROUTE_LABELS[action] ?? action;
}

export const AUDIT_METHODS = ['POST', 'PUT', 'PATCH', 'DELETE'] as const;

/** ISO цагийг Улаанбаатарын цагаар (UTC+8) 'YYYY.MM.DD HH:mm' болгоно */
export function formatUbDateTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const p = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ulaanbaatar',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(d);
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? '';
  return `${g('year')}.${g('month')}.${g('day')} ${g('hour')}:${g('minute')}`;
}
