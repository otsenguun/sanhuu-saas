import { cn } from './cn';

/** MoneyInput (энгийн <input>) -д Input-тэй ижил харагдах класс */
export const moneyFieldClass = (invalid?: boolean, className?: string): string =>
  cn(
    'block h-9 w-full rounded-md border bg-white px-2.5 text-sm text-slate-900 placeholder:text-slate-400',
    'focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 focus:outline-none disabled:bg-slate-100',
    invalid ? 'border-red-500' : 'border-slate-300',
    className,
  );
