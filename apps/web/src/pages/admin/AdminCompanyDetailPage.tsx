import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { ArrowLeft } from 'lucide-react';
import { BillingPeriodLabel, CompanyRoleLabel, SubscriptionStatusLabel, formatMoney, type BillingPeriod, type CompanyRole } from '@sanhuu/shared';
import { useAdminChangePlan, useAdminCompany, useAdminExtend, useAdminManualPayment, useBillingPlans } from '@/api/hooks';
import { errorMessage } from '@/api/errors';
import { Badge, Button, Card, ErrorAlert, Field, Input, Modal, PageHeader, PageLoader, Select } from '@/components/ui';
import { MoneyInput } from '@/components/MoneyInput';
import { useToast } from '@/components/toast-context';
import { INVOICE_STATUS_LABEL, PROVIDER_LABEL, STATUS_TONE, planAmount, summarizeAdminMeta, validateManualPayment, type ManualPaymentErrors, type ManualPaymentForm } from '@/lib/admin';
import { formatDate, formatDateTime, today } from '@/lib/dates';
import { auditActionLabel } from '@/lib/audit-labels';
import { moneyFieldClass } from '@/lib/form-styles';

type Dialog = 'extend' | 'plan' | 'payment' | null;

export function AdminCompanyDetailPage() {
  const { id } = useParams();
  const q = useAdminCompany(id);
  const plans = useBillingPlans();
  const [dialog, setDialog] = useState<Dialog>(null);
  if (q.isLoading) return <PageLoader />;
  if (q.error || !q.data || !id) return <ErrorAlert error={q.error} onRetry={() => void q.refetch()} />;
  const c = q.data;
  const close = () => setDialog(null);
  return (
    <div className="space-y-4">
      <PageHeader
        back={
          <Link to="/admin/companies" className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800">
            <ArrowLeft className="size-3.5" aria-hidden />
            Компаниуд
          </Link>
        }
        title={c.name}
        subtitle={`Регистр ${c.registrationNumber} · Эзэмшигч ${c.ownerEmail ?? '—'}`}
      />
      <Card className="p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-800">Захиалга</h2>
            <div className="mt-2 flex flex-wrap items-center gap-x-6 gap-y-1 text-sm">
              <span>Багц: <b>{c.planName ?? '—'}</b></span>
              <span>Төлөв: {c.status ? <Badge tone={STATUS_TONE[c.status] ?? 'gray'}>{SubscriptionStatusLabel[c.status]}</Badge> : '—'}</span>
              <span>Хугацаа: {c.period ? BillingPeriodLabel[c.period] : '—'}</span>
              <span>Дуусах: <b>{formatDate(c.endsAt) || '—'}</b></span>
              {c.graceEndsAt && <span>Grace дуусах: {formatDate(c.graceEndsAt)}</span>}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setDialog('extend')}>Сунгах</Button>
            <Button onClick={() => setDialog('plan')}>Багц солих</Button>
            <Button variant="primary" onClick={() => setDialog('payment')}>Гараар төлбөр бүртгэх</Button>
          </div>
        </div>
      </Card>

      <Card className="overflow-x-auto">
        <h2 className="px-4 pt-3 text-sm font-semibold text-slate-800">Гишүүд ({c.members.length})</h2>
        <table className="mt-2 w-full text-sm">
          <tbody className="divide-y divide-slate-100">
            {c.members.map((m) => (
              <tr key={m.userId}>
                <td className="px-4 py-2">{m.email}</td>
                <td className="px-4 py-2">{m.fullName}</td>
                <td className="px-4 py-2">{CompanyRoleLabel[m.role as CompanyRole] ?? m.role}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Card className="overflow-x-auto">
        <h2 className="px-4 pt-3 text-sm font-semibold text-slate-800">Нэхэмжлэх, төлбөр</h2>
        {c.invoices.length === 0 ? (
          <p className="px-4 py-3 text-sm text-slate-500">Бүртгэл алга</p>
        ) : (
          <table className="mt-2 w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                {['Дугаар', 'Багц', 'Хугацаа', 'Дүн', 'Төлөв', 'Төлсөн', 'Суваг', 'Лавлагаа'].map((h) => (
                  <th key={h} className="px-4 py-2 font-medium">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {c.invoices.map((i) => (
                <tr key={i.id}>
                  <td className="px-4 py-2">{i.number}</td>
                  <td className="px-4 py-2">{i.planCode}</td>
                  <td className="px-4 py-2">{BillingPeriodLabel[i.period]}</td>
                  <td className="px-4 py-2 tabular-nums">{formatMoney(i.amount)} ₮</td>
                  <td className="px-4 py-2">{INVOICE_STATUS_LABEL[i.status] ?? i.status}</td>
                  <td className="px-4 py-2">{formatDate(i.paidAt)}</td>
                  <td className="px-4 py-2">{i.provider ? (PROVIDER_LABEL[i.provider] ?? i.provider) : ''}</td>
                  <td className="px-4 py-2">{i.reference}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Card className="p-4">
        <h2 className="text-sm font-semibold text-slate-800">Сүүлийн админ үйлдлүүд</h2>
        {c.adminActions.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">Үйлдэл алга</p>
        ) : (
          <ul className="mt-2 divide-y divide-slate-100 text-sm">
            {c.adminActions.map((a, idx) => (
              <li key={idx} className="py-2">
                <div className="flex flex-wrap justify-between gap-2">
                  <b>{auditActionLabel(a.action)}</b>
                  <span className="text-xs text-slate-500">{formatDateTime(a.at)} · {a.byEmail ?? ''}</span>
                </div>
                <div className="text-xs text-slate-500">{summarizeAdminMeta(a.meta)}</div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {dialog === 'extend' && <ExtendDialog id={id} onClose={close} />}
      {dialog === 'plan' && <PlanDialog id={id} current={c.planCode} plans={plans.data ?? []} onClose={close} />}
      {dialog === 'payment' && <PaymentDialog id={id} plans={plans.data ?? []} defaultPlan={c.planCode} onClose={close} />}
    </div>
  );
}

function ExtendDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const m = useAdminExtend();
  const toast = useToast();
  const [days, setDays] = useState('30');
  const [reason, setReason] = useState('');
  const n = Number(days);
  const valid = Number.isInteger(n) && n >= 1 && n <= 366 && reason.trim().length >= 3;
  const submit = async () => {
    try {
      await m.mutateAsync({ id, input: { days: n, reason: reason.trim() } });
      toast.success(`Захиалгыг ${n} хоногоор сунгалаа`);
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  return (
    <DialogShell title="Захиалга сунгах" confirm="Сунгах" valid={valid} loading={m.isPending} error={m.error} onSubmit={() => void submit()} onClose={onClose}>
      <Field label="Хоног (1–366)" required htmlFor="ex-days">
        <Input id="ex-days" inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} />
      </Field>
      <Field label="Шалтгаан" required htmlFor="ex-reason" hint="Дор хаяж 3 тэмдэгт; аудитад бичигдэнэ">
        <Input id="ex-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
      </Field>
    </DialogShell>
  );
}

function PlanDialog({ id, current, plans, onClose }: { id: string; current: string | null; plans: { code: string; name: string }[]; onClose: () => void }) {
  const m = useAdminChangePlan();
  const toast = useToast();
  const [planCode, setPlanCode] = useState(current ?? '');
  const [reason, setReason] = useState('');
  const valid = !!planCode && planCode !== current && reason.trim().length >= 3;
  const submit = async () => {
    try {
      await m.mutateAsync({ id, input: { planCode, reason: reason.trim() } });
      toast.success('Багц солигдлоо (хугацаа өөрчлөгдөөгүй)');
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  return (
    <DialogShell title="Багц солих" confirm="Багц солих" valid={valid} loading={m.isPending} error={m.error} onSubmit={() => void submit()} onClose={onClose}>
      <Field label="Багц" required htmlFor="pl-plan" hint="Захиалгын хугацаа өөрчлөгдөхгүй">
        <Select id="pl-plan" value={planCode} onChange={(e) => setPlanCode(e.target.value)}>
          {plans.map((p) => (
            <option key={p.code} value={p.code}>{p.name}</option>
          ))}
        </Select>
      </Field>
      <Field label="Шалтгаан" required htmlFor="pl-reason">
        <Input id="pl-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
      </Field>
    </DialogShell>
  );
}

function PaymentDialog({ id, plans, defaultPlan, onClose }: { id: string; plans: { code: string; name: string; monthlyPrice: string; yearlyPrice: string }[]; defaultPlan: string | null; onClose: () => void }) {
  const m = useAdminManualPayment();
  const toast = useToast();
  const initialPlan = defaultPlan ?? plans[0]?.code ?? '';
  const [f, setF] = useState<ManualPaymentForm>({
    planCode: initialPlan,
    period: 'monthly',
    amount: planAmount(plans.find((p) => p.code === initialPlan), 'monthly'),
    paidAt: today(),
    reference: '',
    note: '',
  });
  const [errors, setErrors] = useState<ManualPaymentErrors>({});
  const set = (patch: Partial<ManualPaymentForm>) => {
    const next = { ...f, ...patch };
    // Багц/хугацаа өөрчлөгдөхөд дүнг багцын үнээр дахин бөглөнө
    if (patch.planCode !== undefined || patch.period !== undefined) next.amount = planAmount(plans.find((p) => p.code === next.planCode), next.period);
    setF(next);
  };
  const submit = async () => {
    const r = validateManualPayment(f);
    if (!r.ok) return setErrors(r.errors);
    setErrors({});
    try {
      await m.mutateAsync({ id, input: r.input });
      toast.success('Төлбөр бүртгэгдэж, захиалга сунгагдлаа');
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  return (
    <DialogShell title="Гараар төлбөр бүртгэх" confirm="Бүртгэх" valid loading={m.isPending} error={m.error} onSubmit={() => void submit()} onClose={onClose}>
      <p className="text-xs text-slate-500">Банкны шилжүүлгээр орсон төлбөр. QPay-тэй ижил дүрмээр захиалгыг сунгана, e-barimt үүснэ.</p>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Багц" required htmlFor="mp-plan" error={errors.planCode}>
          <Select id="mp-plan" value={f.planCode} onChange={(e) => set({ planCode: e.target.value })}>
            {plans.map((p) => (
              <option key={p.code} value={p.code}>{p.name}</option>
            ))}
          </Select>
        </Field>
        <Field label="Хугацаа" required htmlFor="mp-period">
          <Select id="mp-period" value={f.period} onChange={(e) => set({ period: e.target.value as BillingPeriod })}>
            <option value="monthly">{BillingPeriodLabel.monthly}</option>
            <option value="yearly">{BillingPeriodLabel.yearly}</option>
          </Select>
        </Field>
        <Field label="Төлсөн дүн (₮)" required htmlFor="mp-amount" error={errors.amount} hint="Хөнгөлөлттэй бол өөрчилнө">
          <MoneyInput id="mp-amount" className={moneyFieldClass(!!errors.amount)} value={f.amount} onValueChange={(v) => setF({ ...f, amount: v })} invalid={!!errors.amount} />
        </Field>
        <Field label="Төлсөн огноо" required htmlFor="mp-date" error={errors.paidAt}>
          <Input id="mp-date" type="date" value={f.paidAt} onChange={(e) => set({ paidAt: e.target.value })} />
        </Field>
      </div>
      <Field label="Банкны гүйлгээний дугаар" required htmlFor="mp-ref" error={errors.reference} hint="Давтагдашгүй">
        <Input id="mp-ref" value={f.reference} onChange={(e) => set({ reference: e.target.value })} maxLength={200} invalid={!!errors.reference} />
      </Field>
      <Field label="Тэмдэглэл" htmlFor="mp-note">
        <Input id="mp-note" value={f.note} onChange={(e) => set({ note: e.target.value })} maxLength={300} />
      </Field>
    </DialogShell>
  );
}

function DialogShell({ title, confirm, valid, loading, error, onSubmit, onClose, children }: { title: string; confirm: string; valid: boolean; loading: boolean; error: unknown; onSubmit: () => void; onClose: () => void; children: React.ReactNode }) {
  return (
    <Modal
      open
      onClose={loading ? () => {} : onClose}
      title={title}
      footer={
        <>
          <Button onClick={onClose} disabled={loading}>Болих</Button>
          <Button variant="primary" onClick={onSubmit} loading={loading} disabled={!valid}>{confirm}</Button>
        </>
      }
    >
      <div className="space-y-3">
        {children}
        {error != null && <ErrorAlert error={error} />}
      </div>
    </Modal>
  );
}
