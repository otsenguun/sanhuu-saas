import { createContext, useContext } from 'react';

/** Модулийн хуудсууд түгжигдсэн (багцад ороогүй) үед: `write` Button-ууд үүгээр идэвхгүй болно */
export const ModuleLockContext = createContext<{ locked: boolean; label: string | null }>({ locked: false, label: null });
export const useModuleLock = () => useContext(ModuleLockContext);
export const LOCKED_TITLE = 'Багцад ороогүй модуль — зөвхөн харах горим';
