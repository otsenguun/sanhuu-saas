import { useState } from 'react';
import { FileSpreadsheet, Printer } from 'lucide-react';
import { useCurrentCompany } from '@/api/hooks';
import { Button, ErrorAlert } from '@/components/ui';
import { exportToXlsx, type ExportTable } from '@/lib/export-xlsx';

type TableSource = Omit<ExportTable, 'companyName'> & { companyName?: string };

/**
 * Excel + Хэвлэх товчнууд. `getTable` нь шүүлтүүрт таарах БҮХ мөрийг буцаана
 * (жагсаалтад — хуудсууд дундуур татаж). Ачаалж байх үед "Хүлээнэ үү" харуулна.
 */
export function ExportButtons({
  getTable,
  disabled,
  orientation = 'landscape',
  noPrint,
}: {
  getTable: () => TableSource | Promise<TableSource>;
  disabled?: boolean;
  orientation?: 'portrait' | 'landscape';
  noPrint?: boolean;
}) {
  const { company } = useCurrentCompany();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const t = await getTable();
      await exportToXlsx({ ...t, companyName: t.companyName ?? company?.name });
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <style media="print">{`@page { size: A4 ${orientation}; margin: ${orientation === 'portrait' ? '15mm' : '10mm'}; }`}</style>
      <Button icon={<FileSpreadsheet className="size-4" />} onClick={() => void run()} disabled={disabled || busy} loading={busy}>
        {busy ? 'Хүлээнэ үү…' : 'Excel'}
      </Button>
      {!noPrint && (
        <Button icon={<Printer className="size-4" />} onClick={() => window.print()} disabled={disabled}>
          Хэвлэх
        </Button>
      )}
      {error != null && <ErrorAlert error={error} title="Excel экспорт амжилтгүй" className="basis-full" />}
    </>
  );
}

/** Бүх хуудсыг татаж (дээд тал нь maxRows мөр) нэг массив болгоно */
export async function fetchAllPages<T>(
  fetchPage: (page: number, pageSize: number) => Promise<{ items: T[]; total: number }>,
  maxRows = 10000,
  pageSize = 500,
): Promise<T[]> {
  const out: T[] = [];
  for (let page = 1; out.length < maxRows; page++) {
    const r = await fetchPage(page, pageSize);
    out.push(...r.items);
    if (r.items.length < pageSize || out.length >= r.total) break;
  }
  return out.slice(0, maxRows);
}
