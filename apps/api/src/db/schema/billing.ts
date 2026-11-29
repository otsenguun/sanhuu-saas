import { pgSchema } from 'drizzle-orm/pg-core';

/** Billing schema — эзэмшигч: billing агент. Платформын түвшний (RLS-ээс чөлөөлөгдөнө, апп түвшинд хянана). */
export const billing = pgSchema('billing');
