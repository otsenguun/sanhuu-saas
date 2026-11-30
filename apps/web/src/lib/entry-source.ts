import type { EntrySource } from '@sanhuu/shared';

/** Журналаас засахгүй (автоматаар үүссэн) бичилт: касс/харилцах, эхний үлдэгдэл */
export const isSystemSource = (source: EntrySource | undefined): boolean => !!source && source !== 'manual';
