import { safeStorage } from '@/lib/storage';

/**
 * Нэвтрэлтийн төлөв (React-ээс гадуур, API client-ууд уншина).
 * Access token зөвхөн санах ойд хадгалагдана; refresh token нь httpOnly cookie.
 */
let accessToken: string | null = null;

export const tokenStore = {
  get: (): string | null => accessToken,
  set: (token: string | null): void => {
    accessToken = token;
  },
};

const COMPANY_KEY = 'sanhuu.companyId';
let companyId: string | null = safeStorage.get(COMPANY_KEY);

/** Сонгосон компани — X-Company-Id header-т орно */
export const companyStore = {
  get: (): string | null => companyId,
  set: (id: string | null): void => {
    companyId = id;
    if (id) safeStorage.set(COMPANY_KEY, id);
    else safeStorage.remove(COMPANY_KEY);
  },
};

type Listener = () => void;
const unauthorizedListeners = new Set<Listener>();

/** Refresh амжилтгүй болж session дууссан үед дуудагдана */
export const sessionEvents = {
  onUnauthorized(fn: Listener): () => void {
    unauthorizedListeners.add(fn);
    return () => {
      unauthorizedListeners.delete(fn);
    };
  },
  emitUnauthorized(): void {
    for (const fn of unauthorizedListeners) fn();
  },
};

const paymentRequiredListeners = new Set<Listener>();

const moduleNotInPlanListeners = new Set<(message: string) => void>();

/** Бичих хүсэлт 402 (захиалга дууссан) буцаахад — глобал баннер/цонх сонсоно */
export const subscriptionEvents = {
  onPaymentRequired(fn: Listener): () => void {
    paymentRequiredListeners.add(fn);
    return () => {
      paymentRequiredListeners.delete(fn);
    };
  },
  emitPaymentRequired(): void {
    for (const fn of paymentRequiredListeners) fn();
  },
  /** 403 MODULE_NOT_IN_PLAN — toast + billing холбоос */
  onModuleNotInPlan(fn: (message: string) => void): () => void {
    moduleNotInPlanListeners.add(fn);
    return () => {
      moduleNotInPlanListeners.delete(fn);
    };
  },
  emitModuleNotInPlan(message: string): void {
    for (const fn of moduleNotInPlanListeners) fn(message);
  },
};
