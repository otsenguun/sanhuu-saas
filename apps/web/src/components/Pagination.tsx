import { ChevronLeft, ChevronRight } from 'lucide-react';
import { PAGE_SIZES } from '@/lib/pagination';
import { Button, Select } from './ui';


/** Жагсаалтын доод хэсгийн хуудаслалт (журналын жагсаалттай ижил загвар) */
export function Pagination({
  total,
  page,
  pageSize,
  unitFrom,
  onPage,
  onPageSize,
}: {
  total: number;
  page: number;
  pageSize: number;
  /** Гарах тийн ялгалтай: "баримтаас", "харилцагчаас" */
  unitFrom: string;
  onPage: (page: number) => void;
  onPageSize: (size: number) => void;
}) {
  if (total <= 0) return null;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const first = (page - 1) * pageSize + 1;
  const last = Math.min(page * pageSize, total);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-3 py-2 text-sm text-slate-600 print:hidden">
      <div>
        Нийт <b>{total}</b> {unitFrom} {first}–{last}
      </div>
      <div className="flex items-center gap-2">
        <label className="flex items-center gap-1.5 text-xs">
          Хуудсанд
          <Select value={pageSize} onChange={(e) => onPageSize(Number(e.target.value))} className="h-7 w-20 text-xs">
            {PAGE_SIZES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </Select>
        </label>
        <Button
          size="sm"
          icon={<ChevronLeft className="size-3.5" />}
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
          aria-label="Өмнөх хуудас"
        />
        <span className="text-xs tabular-nums">
          {page} / {totalPages}
        </span>
        <Button
          size="sm"
          icon={<ChevronRight className="size-3.5" />}
          disabled={page >= totalPages}
          onClick={() => onPage(page + 1)}
          aria-label="Дараах хуудас"
        />
      </div>
    </div>
  );
}
