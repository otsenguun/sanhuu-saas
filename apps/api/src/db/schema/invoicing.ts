import { pgSchema } from 'drizzle-orm/pg-core';

/** Invoicing schema — эзэмшигч: invoicing агент. Tenant хүснэгт бүр company_id + (company_id, id) composite FK. */
export const invoicing = pgSchema('invoicing');
