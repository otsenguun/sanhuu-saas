import { Landmark } from 'lucide-react';
import { cn } from '@/lib/cn';

export function Logo({ className, dark = false }: { className?: string; dark?: boolean }) {
  return (
    <div className={cn('flex items-center gap-2', className)}>
      <div className="flex size-8 items-center justify-center rounded-md bg-blue-600 text-white">
        <Landmark className="size-4.5" />
      </div>
      <div className="leading-tight">
        <div className={cn('text-sm font-semibold', dark ? 'text-white' : 'text-slate-900')}>Санхүү</div>
        <div className={cn('text-[11px]', dark ? 'text-slate-400' : 'text-slate-500')}>Нягтлан бодох бүртгэл</div>
      </div>
    </div>
  );
}
