import { pgSchema } from 'drizzle-orm/pg-core';

/**
 * Ledger schema — эзэмшигч: ledger агент.
 * Дүрэм: хүснэгт бүр `company_id uuid not null references platform.companies(id)` баганатай
 * (RLS энэ баганаар автоматаар идэвхжинэ). Мөнгө: numeric(19,2). Огноо: date.
 */
export const ledger = pgSchema('ledger');
