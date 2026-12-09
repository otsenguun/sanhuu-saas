import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CircleCheck, CircleExclamationPoint, Info, X } from 'lucide-react';
import { cn } from '@/lib/cn';
import { ToastContext, type ToastAction, type ToastApi, type ToastTone } from './toast-context';

type Toast = { id: number; message: string; tone: ToastTone; action?: ToastAction };

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seq = useRef(0);

  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const show = useCallback(
    (message: string, tone: ToastTone = 'info', action?: ToastAction) => {
      const id = ++seq.current;
      setToasts((t) => [...t.slice(-3), { id, message, tone, action }]);
      window.setTimeout(() => dismiss(id), tone === 'error' ? 7000 : 4000);
    },
    [dismiss],
  );

  const api = useMemo<ToastApi>(
    () => ({ show, success: (m) => show(m, 'success'), error: (m) => show(m, 'error') }),
    [show],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      {createPortal(
        <div className="pointer-events-none fixed right-4 bottom-4 z-[60] flex w-80 flex-col gap-2 print:hidden" aria-live="polite">
          {toasts.map((t) => (
            <div
              key={t.id}
              role={t.tone === 'error' ? 'alert' : 'status'}
              className={cn(
                'pointer-events-auto flex items-start gap-2 rounded-md border px-3 py-2.5 text-sm shadow-lg',
                t.tone === 'success' && 'border-emerald-200 bg-emerald-50 text-emerald-900',
                t.tone === 'error' && 'border-red-200 bg-red-50 text-red-900',
                t.tone === 'info' && 'border-slate-200 bg-white text-slate-800',
              )}
            >
              {t.tone === 'success' ? (
                <CircleCheck className="mt-0.5 size-4 shrink-0" />
              ) : t.tone === 'error' ? (
                <CircleExclamationPoint className="mt-0.5 size-4 shrink-0" />
              ) : (
                <Info className="mt-0.5 size-4 shrink-0" />
              )}
              <div className="flex-1 whitespace-pre-line">
                {t.message}
                {t.action && (
                  <button
                    type="button"
                    onClick={() => {
                      t.action?.onClick();
                      dismiss(t.id);
                    }}
                    className="mt-1 block font-semibold underline"
                  >
                    {t.action.label}
                  </button>
                )}
              </div>
              <button type="button" onClick={() => dismiss(t.id)} className="opacity-60 hover:opacity-100" aria-label="Хаах">
                <X className="size-3.5" />
              </button>
            </div>
          ))}
        </div>,
        document.body,
      )}
    </ToastContext.Provider>
  );
}
