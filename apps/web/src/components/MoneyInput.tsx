import { useState, type ComponentProps } from 'react';
import { cn } from '@/lib/cn';
import { displayMoneyInput, normalizeMoneyInput, sanitizeMoneyInput } from '@/lib/money-input';

type Props = Omit<ComponentProps<'input'>, 'value' | 'onChange' | 'type'> & {
  value: string;
  onValueChange: (raw: string) => void;
  invalid?: boolean;
};

/**
 * Мөнгөн дүнгийн оролт. Focus-тэй үед цэвэр утга ("1234.5"), бусад үед "1,234.50" харуулна.
 * Буруу тэмдэгт оруулахыг зөвшөөрөхгүй. Утга нь үргэлж string (float ашиглахгүй).
 */
export function MoneyInput({ value, onValueChange, invalid, className, onFocus, onBlur, ...props }: Props) {
  const [focused, setFocused] = useState(false);
  return (
    <input
      {...props}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      aria-invalid={invalid || undefined}
      value={focused ? value : displayMoneyInput(value)}
      onChange={(e) => {
        const next = sanitizeMoneyInput(e.target.value);
        if (next !== null) onValueChange(next);
      }}
      onFocus={(e) => {
        setFocused(true);
        onFocus?.(e);
        const el = e.currentTarget;
        requestAnimationFrame(() => el.select());
      }}
      onBlur={(e) => {
        setFocused(false);
        const normalized = normalizeMoneyInput(value);
        if (normalized !== value) onValueChange(normalized);
        onBlur?.(e);
      }}
      className={cn('text-right tabular-nums', className)}
    />
  );
}
