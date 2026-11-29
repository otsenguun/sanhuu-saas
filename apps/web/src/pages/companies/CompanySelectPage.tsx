import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { Building, ChevronRight, Plus } from 'lucide-react';
import { CompanyRoleLabel, CreateCompanyInput } from '@sanhuu/shared';
import { useCompanies, useCreateCompany } from '@/api/hooks';
import { useSession } from '@/auth/session-context';
import { Logo } from '@/layout/Logo';
import { UserMenu } from '@/layout/AppLayout';
import { Badge, Button, Card, Checkbox, EmptyState, ErrorAlert, Field, Input, PageLoader, Select } from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { currentYear, monthName } from '@/lib/dates';
import { cn } from '@/lib/cn';

type FormIn = z.input<typeof CreateCompanyInput>;
type FormOut = z.output<typeof CreateCompanyInput>;

function CreateCompanyForm({ onCancel, onCreated }: { onCancel?: () => void; onCreated: (id: string) => void }) {
  const create = useCreateCompany();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<FormIn, unknown, FormOut>({
    resolver: zodResolver(CreateCompanyInput),
    defaultValues: { name: '', registrationNumber: '', isVatPayer: false, fiscalYearStartMonth: 1, startYear: currentYear() },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      const company = await create.mutateAsync({ ...values, name: values.name.trim() });
      onCreated(company.id);
    } catch {
      /* create.error-оор харуулна */
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Компанийн нэр" htmlFor="name" error={errors.name?.message} required className="sm:col-span-2">
          <Input id="name" placeholder="Жишээ: Сайн Сан ХХК" autoFocus invalid={!!errors.name} {...register('name')} />
        </Field>
        <Field
          label="Регистрийн дугаар"
          htmlFor="registrationNumber"
          error={errors.registrationNumber?.message}
          hint="Хуулийн этгээдийн 7 оронтой регистр"
          required
        >
          <Input
            id="registrationNumber"
            inputMode="numeric"
            maxLength={7}
            placeholder="1234567"
            invalid={!!errors.registrationNumber}
            {...register('registrationNumber')}
          />
        </Field>
        <Field label="Тайлант жил эхлэх сар" htmlFor="fiscalYearStartMonth" error={errors.fiscalYearStartMonth?.message}>
          <Select id="fiscalYearStartMonth" {...register('fiscalYearStartMonth', { setValueAs: (v) => Number(v) })}>
            {Array.from({ length: 12 }, (_, i) => (
              <option key={i + 1} value={i + 1}>
                {monthName(i + 1)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Бүртгэл эхлэх он" htmlFor="startYear" error={errors.startYear?.message} hint="Анхны тайлант үеүд энэ онд үүснэ" required>
          <Input
            id="startYear"
            type="number"
            min={2000}
            max={2100}
            invalid={!!errors.startYear}
            {...register('startYear', { valueAsNumber: true })}
          />
        </Field>
        <div className="flex items-end pb-2">
          <Checkbox label="НӨАТ төлөгч" {...register('isVatPayer')} />
        </div>
      </div>
      <ErrorAlert error={create.error} />
      <p className="text-xs text-slate-500">Компани үүсэхэд стандарт дансны төлөвлөгөө болон тайлант үеүд автоматаар үүснэ.</p>
      <div className="flex justify-end gap-2">
        {onCancel && <Button onClick={onCancel}>Болих</Button>}
        <Button type="submit" variant="primary" loading={create.isPending} icon={<Plus className="size-4" />}>
          Компани үүсгэх
        </Button>
      </div>
    </form>
  );
}

export function CompanySelectPage() {
  const { data: companies, isLoading, error, refetch } = useCompanies();
  const { companyId, selectCompany } = useSession();
  const navigate = useNavigate();
  const toast = useToast();
  const [showForm, setShowForm] = useState(false);

  const choose = (id: string) => {
    selectCompany(id);
    navigate('/', { replace: true });
  };

  const hasCompanies = (companies?.length ?? 0) > 0;
  const formVisible = showForm || (!isLoading && !error && !hasCompanies);

  return (
    <div className="min-h-screen bg-slate-100">
      <header className="flex h-14 items-center justify-between border-b border-slate-200 bg-white px-6">
        <Logo />
        <UserMenu />
      </header>
      <div className="mx-auto max-w-2xl px-4 py-10">
        <h1 className="text-xl font-semibold text-slate-900">Компани сонгох</h1>
        <p className="mt-1 text-sm text-slate-500">Ажиллах компаниа сонгоно уу, эсвэл шинээр бүртгэнэ үү.</p>

        <div className="mt-6 space-y-6">
          {isLoading ? (
            <PageLoader />
          ) : error ? (
            <ErrorAlert error={error} onRetry={() => void refetch()} />
          ) : hasCompanies ? (
            <Card className="divide-y divide-slate-100">
              {companies!.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => choose(c.id)}
                  className={cn(
                    'flex w-full items-center gap-3 px-4 py-3 text-left first:rounded-t-lg last:rounded-b-lg hover:bg-slate-50',
                    c.id === companyId && 'bg-blue-50/50',
                  )}
                >
                  <div className="flex size-9 shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-500">
                    <Building className="size-4.5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-slate-900">{c.name}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span>РД: {c.registrationNumber}</span>
                      <span>·</span>
                      <span>{CompanyRoleLabel[c.role]}</span>
                      {c.isVatPayer && <Badge tone="blue">НӨАТ төлөгч</Badge>}
                      {c.id === companyId && <Badge tone="green">Сүүлд сонгосон</Badge>}
                    </div>
                  </div>
                  <ChevronRight className="size-4 text-slate-400" />
                </button>
              ))}
            </Card>
          ) : (
            <Card>
              <EmptyState title="Танд бүртгэлтэй компани алга" icon={<Building className="size-8" />}>
                Доорх маягтаар анхны компаниа үүсгэнэ үү.
              </EmptyState>
            </Card>
          )}

          {formVisible ? (
            <Card className="p-5">
              <h2 className="mb-4 text-base font-semibold text-slate-900">Шинэ компани үүсгэх</h2>
              <CreateCompanyForm
                onCancel={hasCompanies ? () => setShowForm(false) : undefined}
                onCreated={(id) => {
                  toast.success('Компани амжилттай үүслээ');
                  choose(id);
                }}
              />
            </Card>
          ) : (
            !isLoading &&
            !error && (
              <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setShowForm(true)}>
                Шинэ компани үүсгэх
              </Button>
            )
          )}
        </div>
      </div>
    </div>
  );
}
