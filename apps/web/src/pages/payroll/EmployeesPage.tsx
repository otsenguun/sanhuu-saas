import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Info, Plus, Users } from 'lucide-react';
import { OrgUnitKindLabel, Residency, ResidencyLabel, type Employee, type OrgUnitKind } from '@sanhuu/shared';
import { useCurrentCompany, useEmployees, useInsuredTypes, useOrgUnits, useSaveEmployee, useSaveOrgUnit } from '@/api/hooks';
import type { PayrollEmployeeListQuery } from '@/api/client';
import { Amount } from '@/components/ledger';
import { FaHead } from '@/components/fixed-assets';
import { MoneyInput } from '@/components/MoneyInput';
import { Pagination } from '@/components/Pagination';
import { useToast } from '@/components/toast-context';
import { Badge, Button, Card, Checkbox, EmptyState, ErrorAlert, Field, Input, Modal, PageHeader, PageLoader, Select } from '@/components/ui';
import { errorMessage } from '@/api/errors';
import { cn } from '@/lib/cn';
import { formatDate, today } from '@/lib/dates';
import { PAGE_SIZES } from '@/lib/pagination';
import { canWriteInvoicing } from '@/lib/permissions';
import { emptyEmployeeDraft, employeeToDraft, parseEmployeeDraft, type EmployeeDraft } from '@/lib/payroll';

/** Салбар/хэлтэс сонгох; «+» дарж шууд шинээр нэмнэ */
function OrgUnitSelect({ id, kind, label, value, error, onChange }: { id: string; kind: OrgUnitKind; label: string; value: string; error?: string; onChange: (v: string) => void }) {
  const q = useOrgUnits(true);
  const save = useSaveOrgUnit();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const options = (q.data ?? []).filter((u) => u.kind === kind && (u.isActive || u.id === value));
  const add = async () => {
    if (!name.trim()) return;
    try {
      const u = await save.mutateAsync({ input: { kind, name, isActive: true } });
      onChange(u.id);
      setName('');
      setAdding(false);
    } catch {
      /* save.error */
    }
  };
  return (
    <Field label={label} htmlFor={id} error={error ?? (save.error ? errorMessage(save.error) : undefined)}>
      <div className="flex gap-1.5">
        <Select id={id} className="flex-1" value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">—</option>
          {options.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
              {u.isActive ? '' : ' (идэвхгүй)'}
            </option>
          ))}
        </Select>
        <Button type="button" icon={<Plus className="size-4" />} aria-label={`Шинэ ${OrgUnitKindLabel[kind].toLowerCase()} нэмэх`} title={`Шинэ ${OrgUnitKindLabel[kind].toLowerCase()} нэмэх`} onClick={() => setAdding((v) => !v)} />
      </div>
      {adding && (
        <div className="mt-1.5 flex gap-1.5">
          <Input
            autoFocus
            aria-label={`Шинэ ${OrgUnitKindLabel[kind].toLowerCase()}`}
            placeholder={`Шинэ ${OrgUnitKindLabel[kind].toLowerCase()}`}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void add();
              }
            }}
          />
          <Button type="button" variant="primary" write loading={save.isPending} onClick={() => void add()}>
            Нэмэх
          </Button>
        </div>
      )}
    </Field>
  );
}

function EmployeeDialog({ employee, onClose }: { employee: Employee | null; onClose: () => void }) {
  const save = useSaveEmployee();
  const toast = useToast();
  const [d, setD] = useState<EmployeeDraft>(() => (employee ? employeeToDraft(employee) : emptyEmployeeDraft(today())));
  const [errors, setErrors] = useState<Partial<Record<keyof EmployeeDraft, string>>>({});
  const set = (patch: Partial<EmployeeDraft>) => setD((x) => ({ ...x, ...patch }));
  const typesQ = useInsuredTypes();
  const types = typesQ.data ?? [];
  const selectedType = types.find((t) => t.code === d.insuredTypeCode.trim());
  const [picker, setPicker] = useState(false);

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
          <Button variant="primary" write loading={save.isPending} onClick={() => void submit()}>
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
        {text('lastName', 'Овог', { required: true, max: 100 })}
        {text('firstName', 'Нэр', { required: true, max: 100 })}
        {text('position', 'Албан тушаал', { max: 100 })}
        <OrgUnitSelect id="emp-branchId" kind="branch" label="Салбар" value={d.branchId} error={errors.branchId} onChange={(v) => set({ branchId: v })} />
        <OrgUnitSelect id="emp-departmentId" kind="department" label="Хэлтэс" value={d.departmentId} error={errors.departmentId} onChange={(v) => set({ departmentId: v })} />
        {text('registrationNumber', 'Регистрийн дугаар', { required: true, max: 10 })}
        <Field label="Үндсэн цалин (₮)" htmlFor="emp-baseSalary" required error={errors.baseSalary} className="md:col-span-2">
          <MoneyInput id="emp-baseSalary" value={d.baseSalary} invalid={!!errors.baseSalary} onValueChange={(v) => set({ baseSalary: v })} className="h-9 w-full rounded-md border border-slate-300 px-2.5 text-right text-sm md:w-1/2" />
        </Field>
        <Field
          label="Даатгуулагчийн төрлийн код"
          htmlFor="emp-insuredTypeCode"
          required
          error={errors.insuredTypeCode}
          className="md:col-span-2"
          hint={d.insuredTypeCode.trim().length === 5 && !selectedType && !typesQ.isLoading ? 'Ийм код жагсаалтад алга' : undefined}
        >
          <div className="flex items-center gap-2">
            <Input id="emp-insuredTypeCode" className="w-28 font-mono" inputMode="numeric" maxLength={5} value={d.insuredTypeCode} invalid={!!errors.insuredTypeCode} onChange={(e) => set({ insuredTypeCode: e.target.value.replace(/\D/g, '') })} />
            <Button type="button" icon={<Info className="size-4" />} aria-label="Даатгуулагчийн төрлийн жагсаалт" title="Даатгуулагчийн төрлийн жагсаалт" onClick={() => setPicker((v) => !v)} />
            <span className="text-sm text-slate-600">{selectedType?.name}</span>
          </div>
          {picker && (
            <ul className="mt-2 max-h-48 divide-y divide-slate-100 overflow-y-auto rounded-md border border-slate-200 text-sm" role="listbox" aria-label="Даатгуулагчийн төрөл">
              {types.map((t) => (
                <li key={t.code} role="option" aria-selected={t.code === d.insuredTypeCode}>
                  <button
                    type="button"
                    className={cn('flex w-full gap-3 px-3 py-1.5 text-left hover:bg-blue-50', t.code === d.insuredTypeCode && 'bg-blue-50')}
                    onClick={() => {
                      set({ insuredTypeCode: t.code });
                      setPicker(false);
                    }}
                  >
                    <span className="font-mono text-xs">{t.code}</span>
                    <span>{t.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Field>
        <Field label="Оршин суух байдал" htmlFor="emp-residency">
          <Select id="emp-residency" value={d.residency} onChange={(e) => set({ residency: e.target.value as Residency })}>
            {Residency.options.map((r) => (
              <option key={r} value={r}>
                {ResidencyLabel[r]}
              </option>
            ))}
          </Select>
        </Field>
        {text('bankName', 'Банкны нэр', { max: 100 })}
        {text('bankAccount', 'Дансны дугаар', { max: 50 })}
        {text('taxpayerNumber', 'Татвар төлөгчийн дугаар', { max: 20 })}
        {text('hireDate', 'Ажилд орсон огноо', { required: true, type: 'date' })}
        <Field label="Төлөв" htmlFor="emp-isActive">
          <Select id="emp-isActive" value={d.isActive ? '1' : '0'} onChange={(e) => set({ isActive: e.target.value === '1' })}>
            <option value="1">Идэвхтэй</option>
            <option value="0">Идэвхгүй</option>
          </Select>
        </Field>
        <fieldset className="grid gap-4 rounded-md border border-slate-200 p-3 md:col-span-2 md:grid-cols-2">
          <legend className="px-1 text-xs font-semibold text-slate-600">Нэмэлт</legend>
          {text('code', 'Ажилтны код', { required: true, max: 20 })}
          {text('terminationDate', 'Ажлаас гарсан огноо', { type: 'date' })}
          {text('phone', 'Утас', { max: 30 })}
          <Field label="ҮОМШӨ-ийн хувь (%)" htmlFor="emp-accidentRate" error={errors.accidentRate} hint="Хоосон бол компанийн анхдагч хувь">
            <Input id="emp-accidentRate" inputMode="decimal" className="w-28" value={d.accidentRate} invalid={!!errors.accidentRate} onChange={(e) => set({ accidentRate: e.target.value.replace(/[^\d.]/g, '') })} />
          </Field>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 md:col-span-2">
            <Checkbox label="НДШ даатгуулдаг" checked={d.ndshInsured} onChange={(e) => set({ ndshInsured: e.target.checked })} />
            <Checkbox label="ХХОАТ-ын хөнгөлөлт эдлэх (үндсэн ажлын байр)" checked={d.pitCreditEligible} onChange={(e) => set({ pitCreditEligible: e.target.checked })} />
          </div>
        </fieldset>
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
            <Button variant="primary" write icon={<Plus className="size-4" />} onClick={() => setDialog({ employee: null })}>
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
                <th className="px-3 py-2">Салбар / хэлтэс</th>
                <th className="w-24 px-3 py-2">Төрлийн код</th>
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
                    <td className="px-3 py-1.5 text-slate-600">{[e.branch?.name, e.department?.name].filter(Boolean).join(' / ')}</td>
                    <td className="px-3 py-1.5 font-mono text-xs" title={e.insuredTypeName ?? undefined}>{e.insuredTypeCode}</td>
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
