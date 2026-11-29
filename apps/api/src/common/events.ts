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

/**
 * Ledger компанийн дансны төлөвлөгөө, үеийг үүсгэж дууссаны дараа (COMPANY_CREATED listener-ийн төгсгөлд)
 * `await emitAsync(LEDGER_INITIALIZED, payload)`. Treasury үүнийг сонсож стандарт касс/харилцах, загваруудыг үүсгэнэ.
 */
export const LEDGER_INITIALIZED = 'ledger.initialized';

export interface LedgerInitializedEvent {
  companyId: string;
  createdByUserId: string;
}
