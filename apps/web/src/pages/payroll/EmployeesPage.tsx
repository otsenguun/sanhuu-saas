import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Plus, Users } from 'lucide-react';
import type { Employee } from '@sanhuu/shared';
import { useCurrentCompany, useEmployees, useSaveEmployee } from '@/api/hooks';
import type { PayrollEmployeeListQuery } from '@/api/client';
import { Amount } from '@/components/ledger';
import { FaHead } from '@/components/fixed-assets';
import { MoneyInput } from '@/components/MoneyInput';
import { Pagination } from '@/components/Pagination';
import { useToast } from '@/components/toast-context';
import { Badge, Button, Card, Checkbox, EmptyState, ErrorAlert, Field, Input, Modal, PageHeader, PageLoader, Select } from '@/components/ui';
import { cn } from '@/lib/cn';
import { formatDate, today } from '@/lib/dates';
import { PAGE_SIZES } from '@/lib/pagination';
import { canWriteInvoicing } from '@/lib/permissions';
import { emptyEmployeeDraft, employeeToDraft, parseEmployeeDraft, type EmployeeDraft } from '@/lib/payroll';

function EmployeeDialog({ employee, onClose }: { employee: Employee | null; onClose: () => void }) {
  const save = useSaveEmployee();
  const toast = useToast();
  const [d, setD] = useState<EmployeeDraft>(() => (employee ? employeeToDraft(employee) : emptyEmployeeDraft(today())));
  const [errors, setErrors] = useState<Partial<Record<keyof EmployeeDraft, string>>>({});
  const set = (patch: Partial<EmployeeDraft>) => setD((x) => ({ ...x, ...patch }));

  const submit = async () => {
    const r = parseEmployeeDraft(d);
    if (!r.ok) {
      setErrors(r.errors);
      return;
    }
    setErrors({});
    try {
      await save.mutateAsync({ id: employee?.id, input: r.data });
      toast.success(employee ? 'Ажилтан шинэчлэгдлээ' : 'Ажилтан нэмэгдлээ');
      onClose();
    } catch {
      /* save.error */
    }
  };

  const text = (k: keyof EmployeeDraft, label: string, opts: { required?: boolean; max?: number; type?: string; className?: string } = {}) => (
    <Field label={label} htmlFor={`emp-${k}`} required={opts.required} error={errors[k]} className={opts.className}>
      <Input
        id={`emp-${k}`}
        type={opts.type}
        value={d[k] as string}
        maxLength={opts.max}
        invalid={!!errors[k]}
        onChange={(e) => set({ [k]: k === 'registrationNumber' ? e.target.value.toUpperCase() : e.target.value } as Partial<EmployeeDraft>)}
      />
    </Field>
  );

  return (
    <Modal
      open
      size="lg"
      onClose={save.isPending ? () => {} : onClose}
      title={employee ? 'Ажилтан засах' : 'Шинэ ажилтан'}
      footer={
        <>
          <Button onClick={onClose} disabled={save.isPending}>
            Болих
          </Button>
          <Button variant="primary" loading={save.isPending} onClick={() => void submit()}>
            Хадгалах
          </Button>
        </>
      }
    >
      <form
        className="grid gap-4 md:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {text('code', 'Ажилтны код', { required: true, max: 20 })}
        {text('registrationNumber', 'Регистрийн дугаар', { required: true, max: 10 })}
        {text('lastName', 'Овог', { required: true, max: 100 })}
        {text('firstName', 'Нэр', { required: true, max: 100 })}
        {text('position', 'Албан тушаал', { max: 100 })}
        {text('department', 'Хэлтэс', { max: 100 })}
        {text('hireDate', 'Ажилд орсон огноо', { required: true, type: 'date' })}
        {text('terminationDate', 'Ажлаас гарсан огноо', { type: 'date' })}
        <Field label="Сарын үндсэн цалин (₮)" htmlFor="emp-baseSalary" required error={errors.baseSalary}>
          <MoneyInput id="emp-baseSalary" value={d.baseSalary} invalid={!!errors.baseSalary} onValueChange={(v) => set({ baseSalary: v })} className="h-9 w-full rounded-md border border-slate-300 px-2.5 text-right text-sm" />
        </Field>
        {text('phone', 'Утас', { max: 30 })}
        {text('bankName', 'Банк', { max: 100 })}
        {text('bankAccount', 'Дансны дугаар', { max: 50 })}
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 md:col-span-2">
          <Checkbox label="НДШ төлөгч" checked={d.ndshInsured} onChange={(e) => set({ ndshInsured: e.target.checked })} />
          <Checkbox label="ХХОАТ-ын хөнгөлөлт эдлэх (үндсэн ажлын байр)" checked={d.pitCreditEligible} onChange={(e) => set({ pitCreditEligible: e.target.checked })} />
          <Checkbox label="Идэвхтэй" checked={d.isActive} onChange={(e) => set({ isActive: e.target.checked })} />
        </div>
        <div className="md:col-span-2">
          <ErrorAlert error={save.error} />
        </div>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

export function EmployeesPage() {
  const [params, setParams] = useSearchParams();
  const { company } = useCurrentCompany();
  const canEdit = canWriteInvoicing(company?.role);
  const [dialog, setDialog] = useState<{ employee: Employee | null } | null>(null);

  const search = params.get('search') ?? '';
  const active = params.get('isActive') === 'true' || params.get('isActive') === 'false' ? (params.get('isActive') as 'true' | 'false') : undefined;
  const page = Math.max(1, Number(params.get('page')) || 1);
  const ps = Number(params.get('pageSize'));
  const pageSize = PAGE_SIZES.includes(ps) ? ps : 20;
  const query = useMemo<PayrollEmployeeListQuery>(() => ({ search: search.trim() || undefined, isActive: active, page, pageSize }), [search, active, page, pageSize]);
  const { data, isLoading, error, refetch, isFetching } = useEmployees(query);

  const update = (patch: Record<string, string | number | undefined>, resetPage = true) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined || v === '') next.delete(k);
      else next.set(k, String(v));
    }
    if (resetPage && !('page' in patch)) next.delete('page');
    setParams(next, { replace: true });
  };
  const items = data?.items ?? [];

  return (
    <div className="max-w-7xl">
      <PageHeader
        title="Ажилтан"
        subtitle="Ажилтны бүртгэл, үндсэн цалин"
        actions={
          canEdit && (
            <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setDialog({ employee: null })}>
              Шинэ ажилтан
            </Button>
          )
        }
      />
      <Card>
        <div className="flex flex-wrap items-end gap-3 border-b border-slate-200 p-3">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-700">Хайх</span>
            <Input className="w-64" placeholder="Код, нэр, регистр, албан тушаал" value={search} onChange={(e) => update({ search: e.target.value })} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-700">Төлөв</span>
            <Select className="w-40" value={active ?? ''} onChange={(e) => update({ isActive: e.target.value })}>
              <option value="">Бүгд</option>
              <option value="true">Идэвхтэй</option>
              <option value="false">Идэвхгүй</option>
            </Select>
          </label>
        </div>
        {isLoading ? (
          <PageLoader />
        ) : error ? (
          <ErrorAlert className="m-3" error={error} onRetry={() => void refetch()} />
        ) : items.length === 0 ? (
          <EmptyState title="Ажилтан олдсонгүй" icon={<Users className="size-8" />}>
            {search || active ? 'Шүүлтүүрээ өөрчилж үзнэ үү.' : 'Эхний ажилтнаа бүртгэнэ үү.'}
          </EmptyState>
        ) : (
          <div className={cn('overflow-x-auto transition-opacity', isFetching && 'opacity-60')}>
            <table className="w-full text-sm">
              <FaHead>
                <th className="w-24 px-3 py-2">Код</th>
                <th className="px-3 py-2">Овог нэр</th>
                <th className="w-28 px-3 py-2">Регистр</th>
                <th className="px-3 py-2">Албан тушаал</th>
                <th className="px-3 py-2">Хэлтэс</th>
                <th className="w-36 px-3 py-2 text-right">Үндсэн цалин</th>
                <th className="w-28 px-3 py-2">Ажилд орсон</th>
                <th className="w-28 px-3 py-2">Төлөв</th>
              </FaHead>
              <tbody className="divide-y divide-slate-100">
                {items.map((e) => (
                  <tr key={e.id} onClick={() => canEdit && setDialog({ employee: e })} className={cn(canEdit && 'cursor-pointer hover:bg-blue-50/50', !e.isActive && 'text-slate-400')}>
                    <td className="px-3 py-1.5 font-mono text-xs">{e.code}</td>
                    <td className="px-3 py-1.5">
                      {e.lastName} {e.firstName}
                    </td>
                    <td className="px-3 py-1.5 font-mono text-xs">{e.registrationNumber}</td>
                    <td className="px-3 py-1.5 text-slate-600">{e.position}</td>
                    <td className="px-3 py-1.5 text-slate-600">{e.department}</td>
                    <td className="px-3 py-1.5 text-right">
                      <Amount value={e.baseSalary} />
                    </td>
                    <td className="px-3 py-1.5 whitespace-nowrap tabular-nums">{formatDate(e.hireDate)}</td>
                    <td className="px-3 py-1.5">
                      <Badge tone={e.isActive ? 'green' : 'gray'}>{e.isActive ? 'Идэвхтэй' : 'Идэвхгүй'}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && <Pagination total={data.total} page={data.page} pageSize={data.pageSize} unitFrom="ажилтнаас" onPage={(p) => update({ page: p }, false)} onPageSize={(s) => update({ pageSize: s })} />}
      </Card>
      {dialog && <EmployeeDialog employee={dialog.employee} onClose={() => setDialog(null)} />}
    </div>
  );
}
