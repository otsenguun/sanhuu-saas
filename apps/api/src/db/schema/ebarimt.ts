import { pgSchema } from 'drizzle-orm/pg-core';

/** Ebarimt schema — эзэмшигч: ebarimt агент. Tenant хүснэгт бүр company_id + (company_id, id) composite FK. */
export const ebarimt = pgSchema('ebarimt');
