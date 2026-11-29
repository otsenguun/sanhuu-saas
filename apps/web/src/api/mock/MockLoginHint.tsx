import { useEffect } from 'react';
import { InfoAlert } from '@/components/ui';
import { resetMockData } from './mock-api';
import { DEMO_USER } from './seed';

/**
 * Нэвтрэх хуудасны mock горимын тусламж: демо хэрэглэгчийн мэдээлэл, өгөгдлийг анхны байдалд оруулах.
 * Зөвхөн VITE_API_MOCK=true үед динамикаар ачаалагдана (production bundle-д орохгүй).
 */
export default function MockLoginHint({ onFill }: { onFill: (email: string, password: string) => void }) {
  // onFill тогтвортой (useCallback) байх ёстой — анх ачаалахад нэг удаа бөглөнө
  useEffect(() => {
    onFill(DEMO_USER.email, DEMO_USER.password);
  }, [onFill]);

  return (
    <InfoAlert className="mt-4 text-xs" tone="amber">
      <div>
        Туршилтын горим. Демо хэрэглэгч: <b>{DEMO_USER.email}</b> / <b>{DEMO_USER.password}</b>
      </div>
      <button
        type="button"
        className="mt-1 font-medium underline hover:no-underline"
        onClick={() => {
          resetMockData();
          window.location.reload();
        }}
      >
        Демо өгөгдлийг анхны байдалд оруулах
      </button>
    </InfoAlert>
  );
}
