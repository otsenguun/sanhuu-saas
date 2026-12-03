import { describe, expect, it } from 'vitest';
import type { Account, CashBankAccount, TransactionTemplate } from '@sanhuu/shared';
import {
  applyTemplate,
  changeDocType,
  draftFromDocument,
  isPartnerRequired,
  templatesForType,
  toCashDocumentInput,
  validateCashDocDraft,
} from './cash-document-form';

const tpl = (p: Partial<TransactionTemplate> & Pick<TransactionTemplate, 'id' | 'direction' | 'counterAccountId'>): TransactionTemplate => ({
  code: p.id,
  name: `Загвар ${p.id}`,
  counterAccountCode: '',
  counterAccountName: '',
  requiresPartner: false,
  isActive: true,
  ...p,
});

const SALES = tpl({ id: 't-sales', name: 'Борлуулалтын орлого', direction: 'receipt', counterAccountId: 'a-6101' });
const AR = tpl({ id: 't-ar', name: 'Авлага орсон', direction: 'receipt', counterAccountId: 'a-1201', requiresPartner: true });
const RENT = tpl({ id: 't-rent', name: 'Түрээс', direction: 'payment', counterAccountId: 'a-7103' });
const OLD = tpl({ id: 't-old', name: 'Хуучин', direction: 'receipt', counterAccountId: 'a-6201', isActive: false });
const TEMPLATES = [SALES, AR, RENT, OLD];

const acc = (id: string, code: string, extra: Partial<Account> = {}): Account => ({
  id,
  code,
  name: code,
  type: 'asset',
  normalBalance: 'debit',
  parentId: null,
  isGroup: false,
  isActive: true,
  partnerLedger: null,
  ...extra,
});
const ACCOUNTS = [acc('a-1101', '1101'), acc('a-6101', '6101'), acc('a-1201', '1201'), acc('a-7103', '7103'), acc('g-110', '110', { isGroup: true })];
const CASH: CashBankAccount = {
  id: 'cb',
  kind: 'cash',
  name: 'Касс',
  accountId: 'a-1101',
  accountCode: '1101',
  accountName: 'Касс',
  bankName: null,
  bankAccountNumber: null,
  isActive: true,
  balance: '0.00',
};

const base = () => draftFromDocument(null, { type: 'receipt', cashBankAccountId: 'cb', date: '2026-11-27' });

describe('cash document template prefill', () => {
  it('lists only active templates of the document direction (keeps the selected inactive one)', () => {
    expect(templatesForType(TEMPLATES, 'receipt').map((t) => t.id)).toEqual(['t-sales', 't-ar']);
    expect(templatesForType(TEMPLATES, 'receipt', 't-old').map((t) => t.id)).toEqual(['t-sales', 't-ar', 't-old']);
    expect(templatesForType(TEMPLATES, 'payment').map((t) => t.id)).toEqual(['t-rent']);
  });

  it('prefills the counter account and an empty description from the template', () => {
    const d = applyTemplate(base(), SALES);
    expect(d).toMatchObject({ templateId: 't-sales', counterAccountId: 'a-6101', description: 'Борлуулалтын орлого' });
  });

  it('keeps a user-typed description but replaces one that came from the previous template', () => {
    const typed = applyTemplate({ ...base(), description: 'Миний тайлбар' }, SALES);
    expect(typed.description).toBe('Миний тайлбар');
    const switched = applyTemplate(applyTemplate(base(), SALES), AR, SALES);
    expect(switched).toMatchObject({ templateId: 't-ar', counterAccountId: 'a-1201', description: 'Авлага орсон' });
  });

  it('clearing the template keeps the chosen counter account', () => {
    const d = applyTemplate(applyTemplate(base(), SALES), null);
    expect(d).toMatchObject({ templateId: '', counterAccountId: 'a-6101' });
  });

  it('marks the partner as required for requiresPartner templates and validates it', () => {
    const d = { ...applyTemplate(base(), AR), amount: '1000' };
    expect(isPartnerRequired(d, TEMPLATES)).toBe(true);
    const ctx = { templates: TEMPLATES, accounts: ACCOUNTS, cashAccounts: [CASH] };
    expect(validateCashDocDraft(d, ctx).partnerId).toBeTruthy();
    expect(validateCashDocDraft({ ...d, partnerId: 'p1' }, ctx)).toEqual({});
    expect(isPartnerRequired(applyTemplate(base(), SALES), TEMPLATES)).toBe(false);
  });

  it('changing the type drops a template of the other direction and what it filled in', () => {
    const d = changeDocType(applyTemplate(base(), SALES), 'payment', TEMPLATES);
    expect(d).toMatchObject({ type: 'payment', templateId: '', counterAccountId: '', description: '' });
    const manual = changeDocType({ ...applyTemplate(base(), SALES), counterAccountId: 'a-1201', description: 'Гараар' }, 'payment', TEMPLATES);
    expect(manual).toMatchObject({ templateId: '', counterAccountId: 'a-1201', description: 'Гараар' });
  });

  it('validates the counter account, amount and builds the API input', () => {
    const ctx = { templates: TEMPLATES, accounts: ACCOUNTS, cashAccounts: [CASH] };
    const errors = validateCashDocDraft({ ...base(), counterAccountId: 'a-1101', description: 'x' }, ctx);
    expect(errors.counterAccountId).toBeTruthy();
    expect(errors.amount).toBeTruthy();
    expect(validateCashDocDraft({ ...base(), counterAccountId: 'g-110', amount: '1', description: 'x' }, ctx).counterAccountId).toBeTruthy();

    const input = toCashDocumentInput({ ...applyTemplate(base(), SALES), amount: '1234.5', personName: '  ' });
    expect(input).toEqual({
      type: 'receipt',
      cashBankAccountId: 'cb',
      date: '2026-11-27',
      templateId: 't-sales',
      counterAccountId: 'a-6101',
      partnerId: null,
      amount: '1234.50',
      description: 'Борлуулалтын орлого',
      personName: null,
    });
  });
});
