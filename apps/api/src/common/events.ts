/**
 * Модуль хоорондын event-ууд (EventEmitter2). Platform emit хийнэ, ledger сонсоно.
 * Platform: `await this.events.emitAsync(COMPANY_CREATED, payload)` — listener дуусахыг хүлээнэ.
 * Ledger:   `@OnEvent(COMPANY_CREATED, { promisify: true })`
 */
export const COMPANY_CREATED = 'company.created';

export interface CompanyCreatedEvent {
  companyId: string;
  createdByUserId: string;
  startYear: number;
  fiscalYearStartMonth: number;
}
