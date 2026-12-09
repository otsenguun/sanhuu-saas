import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { Clock, CreditCard, Lock, TriangleExclamationPoint } from 'lucide-react';
import { SUBSCRIPTION_READ_ONLY_MESSAGE } from '@sanhuu/shared';
import { qk, useCurrentCompany, useSubscription } from '@/api/hooks';
import { subscriptionEvents } from '@/api/session';
import { useSession } from '@/auth/session-context';
import { cn } from '@/lib/cn';
import { canPayBilling } from '@/lib/permissions';
import { READ_ONLY_BANNER, subscriptionBadgeState } from '@/lib/subscription';
import { useToast } from './toast-context';
import { Badge, Button, LinkButton, Modal } from './ui';

export const BILLING_PATH = '/settings/billing';

/** Толгойн хэсэгт: захиалгын төлөв, үлдсэн хоног (сүүлийн 7 хоног, grace, read_only үед анхааруулгын өнгөтэй) */
export function SubscriptionBadge() {
  const { data } = useSubscription();
  const state = subscriptionBadgeState(data);
  if (!state) return null;
  const Icon = state.readOnly ? Lock : state.warning ? TriangleExclamationPoint : Clock;
  return (
    <Link to={BILLING_PATH} title={state.title} className="rounded focus-visible:outline-2 focus-visible:outline-blue-600">
      <Badge tone={state.tone} className={cn(state.warning && 'font-semibold')}>
        <Icon className="size-3.5" aria-hidden />
        {state.label}
      </Badge>
    </Link>
  );
}

/**
 * Глобал: (1) захиалга read_only/cancelled эсвэл 402 ирсэн бол байнгын баннер;
 * (2) бичих хүсэлт 402 буцаахад тайлбар цонх. Компани солигдоход AppLayout `key`-ээр шинэчилнэ.
 */
export function SubscriptionNotice() {
  const { data } = useSubscription();
  const { company } = useCurrentCompany();
  const { companyId } = useSession();
  const qc = useQueryClient();
  const [blocked, setBlocked] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const toast = useToast();
  const navigate = useNavigate();
  useEffect(
    () => subscriptionEvents.onModuleNotInPlan((m) => toast.show(m, 'error', { label: 'Багц ахиулах', onClick: () => navigate(BILLING_PATH) })),
    [toast, navigate],
  );

  useEffect(
    () =>
      subscriptionEvents.onPaymentRequired(() => {
        setBlocked(true);
        setModalOpen(true);
        void qc.invalidateQueries({ queryKey: qk.subscription(companyId) });
      }),
    [qc, companyId],
  );

  const readOnly = data ? !data.canWrite : blocked;
  const canPay = canPayBilling(company?.role);

  return (
    <>
      {readOnly && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-red-200 bg-red-50 px-5 py-2 text-sm text-red-800 print:hidden"
        >
          <Lock className="size-4 shrink-0" aria-hidden />
          <span className="font-semibold">{READ_ONLY_BANNER}</span>
          <span className="text-red-700">Өгөгдөл устахгүй — харах, тайлан хэвлэх боломжтой. Шинэ бичилт, засвар хийх боломжгүй.</span>
          <LinkButton to={BILLING_PATH} size="sm" variant="danger" icon={<CreditCard className="size-3.5" />} className="ml-auto">
            Төлбөр төлөх
          </LinkButton>
        </div>
      )}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={READ_ONLY_BANNER}
        size="sm"
        footer={
          <>
            <Button onClick={() => setModalOpen(false)}>Хаах</Button>
            <LinkButton to={BILLING_PATH} variant="primary" icon={<CreditCard className="size-4" />} onClick={() => setModalOpen(false)}>
              Төлбөр төлөх
            </LinkButton>
          </>
        }
      >
        <div className="space-y-2 text-sm text-slate-700">
          <p>{SUBSCRIPTION_READ_ONLY_MESSAGE}</p>
          {!canPay && <p className="text-slate-500">Төлбөрийг компанийн эзэмшигч (owner) төлнө. Эзэмшигчид мэдэгдэнэ үү.</p>}
        </div>
      </Modal>
    </>
  );
}
