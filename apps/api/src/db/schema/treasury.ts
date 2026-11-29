import { pgSchema } from 'drizzle-orm/pg-core';

/**
 * Treasury schema (касс, харилцах) — эзэмшигч: ledger+treasury агент (Iteration 2).
 * Дүрэм: хүснэгт бүр `company_id` баганатай, хүснэгт хоорондын холбоос (company_id, id) composite FK.
 * Мөнгө numeric(19,2), огноо date.
 */
export const treasury = pgSchema('treasury');
