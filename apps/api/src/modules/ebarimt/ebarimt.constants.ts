import type { CompanyRole } from '@sanhuu/shared';

/** Баримт хэвлэх/буцаах, дахин оролдох эрх. Унших — компанийн бүх гишүүн. */
export const EBARIMT_WRITE_ROLES: CompanyRole[] = ['owner', 'chief_accountant', 'accountant'];
/** Тохиргоо өөрчлөх */
export const EBARIMT_SETTINGS_ROLES: CompanyRole[] = ['owner', 'chief_accountant'];

/** Invoicing: борлуулалтын нэхэмжлэх батлагдсаны дараа (transaction commit-ийн дараа) emit хийнэ */
export const SALES_INVOICE_POSTED = 'invoicing.sales-invoice.posted';
/** Invoicing: борлуулалтын нэхэмжлэх цуцлагдсаны дараа emit хийнэ */
export const SALES_INVOICE_CANCELLED = 'invoicing.sales-invoice.cancelled';

export interface SalesInvoiceEvent {
  companyId: string;
  invoiceId: string;
  userId: string;
}
