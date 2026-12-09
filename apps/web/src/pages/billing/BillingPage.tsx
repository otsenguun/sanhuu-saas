import { useEffect, useState, type ReactNode } from 'react';
import QRCode from 'qrcode';
import { Check, X, CircleCheck, CircleX, CreditCard, ExternalLink, Hourglass, QrCode, Receipt, Smartphone } from 'lucide-react';
import {
  BillingInvoiceStatusLabel,
  BillingModuleLabel,
  type BillingModuleCode,
  BillingPeriod,
  BillingPeriodLabel,
  SubscriptionStatusLabel,
  formatMoney,
  type BillingInvoiceStatus,
  type BillingReceipt,
  type BillingPlan,
  type CheckoutInput,
  type SubscriptionInfo,
} from '@sanhuu/shared';
import { useBillingInvoiceStatus, useBillingInvoices, useBillingPlans, useCheckout, useCurrentCompany, useSubscription } from '@/api/hooks';
import { errorMessage } from '@/api/errors';
import { Badge, Button, Card, EmptyState, ErrorAlert, InfoAlert, Modal, PageHeader, PageLoader, Spinner } from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { cn } from '@/lib/cn';
import { formatDate, formatDateTime } from '@/lib/dates';
import { canPayBilling, canViewBillingInvoices } from '@/lib/permissions';
import {
  BILLING_RECEIPT_TYPE_LABEL,
  billingReceiptBadge,
  canViewBillingReceipt,
  qrImageSrc,
  subscriptionBadgeState,
  yearlySavings,
} from '@/lib/subscription';

const mnt = (v: string) => `${formatMoney(v)} ₮`;

const invoiceTone: Record<BillingInvoiceStatus, 'amber' | 'green' | 'gray' | 'red'> = {
  pending: 'amber',
  paid: 'green',
  cancelled: 'gray',
  expired: 'red',
};

export function BillingPage() {
  const { company } = useCurrentCompany();
  const subQ = useSubscription();
  const plansQ = useBillingPlans();
  const canPay = canPayBilling(company?.role);
  const canSeeInvoices = canViewBillingInvoices(company?.role);
  const checkout = useCheckout();
  const toast = useToast();
  const [period, setPeriod] = useState<BillingPeriod>('monthly');
  const [invoiceId, setInvoiceId] = useState<string | null>(null);
  const [lastInput, setLastInput] = useState<CheckoutInput | null>(null);

  const start = async (input: CheckoutInput) => {
    setLastInput(input);
    try {
      const invoice = await checkout.mutateAsync(input);
      setInvoiceId(invoice.id);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <div className="max-w-6xl">
      <PageHeader
        title="Захиалга"
        subtitle="Багц, төлбөр (QPay). Захиалгын хугацаа дууссан ч өгөгдөл устахгүй — зөвхөн унших горимд шилжинэ."
      />

      {subQ.isLoading ? (
        <PageLoader />
      ) : subQ.error ? (
        <ErrorAlert error={subQ.error} onRetry={() => void subQ.refetch()} />
      ) : (
        subQ.data && <CurrentSubscription info={subQ.data} />
      )}

      <div className="mt-6 mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-slate-900">Багцууд</h2>
        <div className="inline-flex h-9 rounded-md border border-slate-300 bg-white p-0.5" role="radiogroup" aria-label="Төлбөрийн хугацаа">
          {BillingPeriod.options.map((p) => (
            <button
              key={p}
              type="button"
              role="radio"
              aria-checked={period === p}
              onClick={() => setPeriod(p)}
              className={cn(
                'rounded px-3 text-sm font-medium',
                period === p ? 'bg-blue-700 text-white' : 'text-slate-600 hover:bg-slate-100',
              )}
            >
              {BillingPeriodLabel[p]}
            </button>
          ))}
        </div>
      </div>

      {!canPay && (
        <InfoAlert className="mb-3">
          Төлбөрийг зөвхөн компанийн эзэмшигч (owner) төлнө. Захиалга сунгах шаардлагатай бол эзэмшигчид хандана уу.
        </InfoAlert>
      )}

      {plansQ.isLoading ? (
        <PageLoader />
      ) : plansQ.error ? (
        <ErrorAlert error={plansQ.error} onRetry={() => void plansQ.refetch()} />
      ) : (
        <div className="grid gap-4 md:grid-cols-3">
          {(plansQ.data ?? []).map((plan) => (
            <PlanCard
              key={plan.id}
              plan={plan}
              period={period}
              current={subQ.data?.subscription?.plan.code === plan.code}
              canPay={canPay}
              loading={checkout.isPending && lastInput?.planCode === plan.code}
              disabled={checkout.isPending}
              onSelect={() => void start({ planCode: plan.code, period })}
            />
          ))}
        </div>
      )}

      {canSeeInvoices && <InvoicesSection onOpen={setInvoiceId} />}

      <CheckoutDialog
        invoiceId={invoiceId}
        onClose={() => setInvoiceId(null)}
        onRetry={lastInput && canPay ? () => void start(lastInput) : undefined}
        retrying={checkout.isPending}
      />
    </div>
  );
}

function CurrentSubscription({ info }: { info: SubscriptionInfo }) {
  const sub = info.subscription;
  const badge = subscriptionBadgeState(info);
  if (!sub) {
    return <InfoAlert>Энэ компанид захиалга шаардлагагүй (хязгаарлалтгүй).</InfoAlert>;
  }
  return (
    <Card className={cn('p-4', badge?.readOnly && 'border-red-300', badge?.warning && !badge.readOnly && 'border-amber-300')}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-xs text-slate-500">Одоогийн багц</div>
          <div className="mt-0.5 flex items-center gap-2 text-lg font-semibold text-slate-900">
            {sub.plan.name}
            {badge && <Badge tone={badge.tone}>{SubscriptionStatusLabel[sub.status]}</Badge>}
          </div>
          {sub.plan.description && <div className="text-sm text-slate-500">{sub.plan.description}</div>}
        </div>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-4">
          <Info label="Төлбөрийн хугацаа">{sub.period ? BillingPeriodLabel[sub.period] : 'Туршилт'}</Info>
          <Info label={sub.status === 'trialing' ? 'Туршилт дуусах' : 'Хугацаа дуусах'}>{formatDate(sub.currentPeriodEnd)}</Info>
          {sub.graceEndsAt && <Info label="Нэмэлт хугацаа дуусах">{formatDate(sub.graceEndsAt)}</Info>}
          <Info label="Үлдсэн хоног">
            <span className={cn('font-semibold', badge?.warning ? 'text-amber-700' : 'text-slate-900', badge?.readOnly && 'text-red-700')}>
              {info.daysLeft ?? '—'}
            </span>
          </Info>
        </dl>
      </div>
      {badge?.readOnly ? (
        <ErrorAlert className="mt-3" error="Захиалгын хугацаа дууссан — зөвхөн унших горим. Төлбөр төлж захиалгаа сэргээнэ үү." />
      ) : sub.status === 'grace' || sub.status === 'past_due' ? (
        <InfoAlert tone="amber" className="mt-3">
          Захиалгын хугацаа дууссан. {info.daysLeft} хоногийн дараа зөвхөн унших горимд шилжинэ — төлбөрөө төлнө үү.
        </InfoAlert>
      ) : badge?.warning ? (
        <InfoAlert tone="amber" className="mt-3">
          {sub.status === 'trialing' ? 'Туршилтын' : 'Захиалгын'} хугацаа дуусахад {info.daysLeft} хоног үлдлээ. Одоо сунгавал үлдсэн хоног
          хадгалагдана.
        </InfoAlert>
      ) : null}
    </Card>
  );
}

function Info({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-slate-900">{children}</dd>
    </div>
  );
}

function PlanCard({
  plan,
  period,
  current,
  canPay,
  loading,
  disabled,
  onSelect,
}: {
  plan: BillingPlan;
  period: BillingPeriod;
  current: boolean;
  canPay: boolean;
  loading: boolean;
  disabled: boolean;
  onSelect: () => void;
}) {
  const savings = yearlySavings(plan);
  const price = period === 'yearly' ? plan.yearlyPrice : plan.monthlyPrice;
  return (
    <Card className={cn('flex flex-col p-4', current && 'border-blue-400 ring-1 ring-blue-200')}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-base font-semibold text-slate-900">{plan.name}</h3>
        {current && <Badge tone="blue">Одоогийн багц</Badge>}
      </div>
      {plan.description && <p className="mt-1 text-sm text-slate-500">{plan.description}</p>}
      <div className="mt-3">
        <span className="text-2xl font-bold text-slate-900 tabular-nums">{mnt(price)}</span>
        <span className="text-sm text-slate-500"> / {period === 'yearly' ? 'жил' : 'сар'}</span>
      </div>
      <div className="mt-1 min-h-5 text-xs">
        {period === 'yearly'
          ? Number(savings.amount) > 0 && (
              <span className="font-medium text-emerald-700">
                Жилээр төлбөл {mnt(savings.amount)} ({savings.percent}%) хэмнэнэ
              </span>
            )
          : Number(savings.amount) > 0 && (
              <span className="text-slate-500">
                Жилээр: {mnt(plan.yearlyPrice)} — {savings.percent}% хямд
              </span>
            )}
      </div>
      <ul className="mt-3 flex-1 space-y-1 text-sm text-slate-700">
        <li>Хэрэглэгч: {plan.maxUsers ?? 'хязгааргүй'}</li>
        <li>Компани: {plan.maxCompanies ?? 'хязгааргүй'}</li>
        {(Object.keys(BillingModuleLabel) as BillingModuleCode[]).map((m) => {
          const has = plan.modules.includes(m);
          return (
            <li key={m} className={has ? 'flex items-center gap-1.5' : 'flex items-center gap-1.5 text-slate-400'}>
              {has ? <Check className="size-3.5 text-emerald-600" aria-label="Орсон" /> : <X className="size-3.5" aria-label="Ороогүй" />}{' '}
              {BillingModuleLabel[m]}
            </li>
          );
        })}
      </ul>
      <Button
        className="mt-4"
        variant={current ? 'primary' : 'secondary'}
        icon={<CreditCard className="size-4" />}
        loading={loading}
        disabled={!canPay || disabled}
        title={canPay ? undefined : 'Төлбөрийг зөвхөн эзэмшигч төлнө'}
        onClick={onSelect}
      >
        {current ? 'Сунгах' : 'Сонгох'} ({BillingPeriodLabel[period].toLowerCase()})
      </Button>
    </Card>
  );
}

function InvoicesSection({ onOpen }: { onOpen: (id: string) => void }) {
  const { company } = useCurrentCompany();
  const { data, isLoading, error, refetch } = useBillingInvoices(true);
  const canPay = canPayBilling(company?.role);
  const [receipt, setReceipt] = useState<{
    number: string;
    receipt: BillingReceipt;
  } | null>(null);
  return (
    <div className="mt-6">
      <h2 className="mb-3 text-base font-semibold text-slate-900">Нэхэмжлэх</h2>
      <Card>
        {isLoading ? (
          <PageLoader />
        ) : error ? (
          <ErrorAlert className="m-3" error={error} onRetry={() => void refetch()} />
        ) : !data?.length ? (
          <EmptyState title="Нэхэмжлэх алга" icon={<Receipt className="size-8" />} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
                  <th className="px-3 py-2">Дугаар</th>
                  <th className="px-3 py-2">Багц</th>
                  <th className="px-3 py-2">Хугацаа</th>
                  <th className="px-3 py-2 text-right">Дүн</th>
                  <th className="px-3 py-2">Төлөв</th>
                  <th className="px-3 py-2">E-barimt</th>
                  <th className="px-3 py-2">Үүсгэсэн</th>
                  <th className="px-3 py-2">Төлсөн</th>
                  <th className="w-28 px-3 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.map((inv) => (
                  <tr key={inv.id} className="hover:bg-slate-50">
                    <td className="px-3 py-1.5 font-mono text-xs">{inv.number}</td>
                    <td className="px-3 py-1.5">{inv.planName}</td>
                    <td className="px-3 py-1.5">{BillingPeriodLabel[inv.period]}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{mnt(inv.amount)}</td>
                    <td className="px-3 py-1.5">
                      <Badge tone={invoiceTone[inv.status]}>{BillingInvoiceStatusLabel[inv.status]}</Badge>
                    </td>
                    <td className="px-3 py-1.5">
                      {(() => {
                        const b = inv.status === 'paid' ? billingReceiptBadge(inv.ebarimt) : null;
                        return b ? (
                          <span title={inv.ebarimt?.error ?? undefined}>
                            <Badge tone={b.tone}>{b.label}</Badge>
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        );
                      })()}
                    </td>
                    <td className="px-3 py-1.5 whitespace-nowrap text-slate-600">{formatDateTime(inv.createdAt)}</td>
                    <td className="px-3 py-1.5 whitespace-nowrap text-slate-600">{formatDateTime(inv.paidAt)}</td>
                    <td className="px-3 py-1.5 text-right">
                      {inv.ebarimt && canViewBillingReceipt(inv.ebarimt) && (
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={<Receipt className="size-3.5" />}
                          onClick={() =>
                            setReceipt({
                              number: inv.number,
                              receipt: inv.ebarimt!,
                            })
                          }
                        >
                          Баримт харах
                        </Button>
                      )}
                      {inv.status === 'pending' && (
                        <Button size="sm" variant="ghost" icon={<QrCode className="size-3.5" />} onClick={() => onOpen(inv.id)}>
                          {canPay ? 'Төлөх' : 'Шалгах'}
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <ReceiptDialog data={receipt} onClose={() => setReceipt(null)} />
    </div>
  );
}

function ReceiptDialog({ data, onClose }: { data: { number: string; receipt: BillingReceipt } | null; onClose: () => void }) {
  const r = data?.receipt;
  const [qr, setQr] = useState<string | null>(null);
  const qrData = r?.qrData ?? null;
  useEffect(() => {
    if (!qrData) return;
    let cancelled = false;
    void QRCode.toDataURL(qrData, { width: 200, margin: 1 }).then((u) => !cancelled && setQr(u));
    return () => {
      cancelled = true;
      setQr(null);
    };
  }, [qrData]);
  const row = (label: string, value: ReactNode) => (
    <div className="flex justify-between gap-4 py-1.5 text-sm">
      <dt className="text-slate-500">{label}</dt>
      <dd className="text-right font-medium break-all text-slate-900">{value}</dd>
    </div>
  );
  return (
    <Modal open={!!data} onClose={onClose} size="sm" title={data ? `E-barimt · ${data.number}` : 'E-barimt'}>
      {r && (
        <>
          <dl className="divide-y divide-slate-100">
            {row('ДДТД', <span className="font-mono text-xs">{r.ddtd ?? '—'}</span>)}
            {row('Төрөл', r.type ? BILLING_RECEIPT_TYPE_LABEL[r.type] : '—')}
            {r.type === 'B2C_RECEIPT' && row('Сугалаа', <span className="font-mono text-xs">{r.lottery ?? '—'}</span>)}
            {row('Гарсан огноо', formatDateTime(r.issuedAt))}
          </dl>
          {r.error && (
            <InfoAlert tone="amber" className="mt-3">
              {r.error}
            </InfoAlert>
          )}
          {qr && <img src={qr} alt="E-barimt QR" className="mx-auto mt-3 size-44" />}
        </>
      )}
    </Modal>
  );
}

/** QR + банкны аппын холбоос, ~5 секунд тутам төлөв шалгана. paid / expired төлөвийг тодорхой харуулна. */
function CheckoutDialog({
  invoiceId,
  onClose,
  onRetry,
  retrying,
}: {
  invoiceId: string | null;
  onClose: () => void;
  onRetry?: () => void;
  retrying: boolean;
}) {
  const { data: invoice, error, isLoading } = useBillingInvoiceStatus(invoiceId);
  const subQ = useSubscription();
  const qr = qrImageSrc(invoice?.qrImage);
  const status = invoice?.status;

  return (
    <Modal
      open={!!invoiceId}
      onClose={onClose}
      title={invoice ? `Төлбөр төлөх · ${invoice.number}` : 'Төлбөр төлөх'}
      size="lg"
      footer={
        <>
          {(status === 'expired' || status === 'cancelled') && onRetry && (
            <Button variant="primary" loading={retrying} onClick={onRetry}>
              Шинэ нэхэмжлэх үүсгэх
            </Button>
          )}
          <Button onClick={onClose}>{status === 'paid' ? 'Дуусгах' : 'Хаах'}</Button>
        </>
      }
    >
      {isLoading || !invoice ? (
        error ? (
          <ErrorAlert error={error} />
        ) : (
          <PageLoader label="Нэхэмжлэх ачаалж байна…" />
        )
      ) : status === 'paid' ? (
        <div className="flex flex-col items-center gap-2 py-6 text-center">
          <CircleCheck className="size-12 text-emerald-600" aria-hidden />
          <div className="text-lg font-semibold text-slate-900">Төлбөр амжилттай төлөгдлөө</div>
          <div className="text-sm text-slate-600">
            {invoice.planName} багц, {BillingPeriodLabel[invoice.period].toLowerCase()} — {mnt(invoice.amount)}
          </div>
          {subQ.data?.subscription?.currentPeriodEnd && (
            <div className="text-sm text-slate-600">
              Захиалга <b>{formatDate(subQ.data.subscription.currentPeriodEnd)}</b> хүртэл сунгагдлаа.
            </div>
          )}
        </div>
      ) : status === 'expired' || status === 'cancelled' ? (
        <div className="flex flex-col items-center gap-2 py-6 text-center">
          <CircleX className="size-12 text-red-600" aria-hidden />
          <div className="text-lg font-semibold text-slate-900">Нэхэмжлэх {status === 'expired' ? 'хугацаа дууссан' : 'цуцлагдсан'}</div>
          <div className="text-sm text-slate-600">Энэ нэхэмжлэхээр төлөх боломжгүй. Шинэ нэхэмжлэх үүсгэнэ үү.</div>
        </div>
      ) : (
        <div className="grid gap-5 md:grid-cols-[auto_1fr]">
          <div className="flex flex-col items-center gap-2">
            {qr ? (
              <img src={qr} alt="QPay QR код" className="size-52 rounded-md border border-slate-200 bg-white p-1" />
            ) : (
              <div className="flex size-52 items-center justify-center rounded-md border border-dashed border-slate-300 text-slate-400">
                <QrCode className="size-10" />
              </div>
            )}
            <div className="text-xl font-bold text-slate-900 tabular-nums">{mnt(invoice.amount)}</div>
            <div className="text-xs text-slate-500">
              {invoice.planName} · {BillingPeriodLabel[invoice.period]}
            </div>
          </div>
          <div className="space-y-3">
            <div
              className="flex items-center gap-2 rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900"
              role="status"
            >
              <Spinner className="size-4 text-blue-600" />
              Төлбөр хүлээж байна… Банкны аппаар QR уншуулна уу. Төлөгдмөгц автоматаар шинэчлэгдэнэ.
            </div>
            {invoice.expiresAt && (
              <div className="flex items-center gap-1.5 text-xs text-slate-500">
                <Hourglass className="size-3.5" aria-hidden /> Хүчинтэй хугацаа: {formatDateTime(invoice.expiresAt)} хүртэл
              </div>
            )}
            {invoice.deeplinks.length > 0 && (
              <div>
                <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-slate-600">
                  <Smartphone className="size-3.5" aria-hidden /> Утаснаас банкны аппаар төлөх
                </div>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                  {invoice.deeplinks.map((d) => (
                    <a
                      key={d.name}
                      href={d.link}
                      className="flex items-center gap-2 rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-700 hover:bg-slate-50"
                      title={d.description ?? d.name}
                    >
                      {d.logo ? <img src={d.logo} alt="" className="size-5 rounded" /> : <CreditCard className="size-4 text-slate-400" />}
                      <span className="truncate">{d.description ?? d.name}</span>
                    </a>
                  ))}
                </div>
              </div>
            )}
            {invoice.paymentUrl && (
              <a
                href={invoice.paymentUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-sm font-medium text-blue-700 hover:underline"
              >
                <ExternalLink className="size-4" /> Хөтөчөөс QPay-ээр төлөх
              </a>
            )}
            {error ? <ErrorAlert error={error} title="Төлөв шалгахад алдаа гарлаа (дахин оролдоно)" /> : null}
          </div>
        </div>
      )}
    </Modal>
  );
}
