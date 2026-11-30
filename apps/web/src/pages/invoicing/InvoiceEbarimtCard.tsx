import { useState } from 'react';
import { Link } from 'react-router';
import { Receipt as ReceiptIcon, RefreshCw, Undo2 } from 'lucide-react';
import { PaymentCodeLabel, ReceiptTypeLabel, type Invoice, type PaymentCode, type Receipt } from '@sanhuu/shared';
import { useEbarimtSettings, useIssueReceipt, useReceipts, useRetryReceipt, useReturnReceipt } from '@/api/hooks';
import { ReceiptIdentifiers, ReceiptStatusBadge } from '@/components/ebarimt';
import { Button, Card, ConfirmDialog, ErrorAlert, Field, Input, Modal, Select } from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { formatDateTime } from '@/lib/dates';

function IssueDialog({ inv, onClose }: { inv: Invoice; onClose: () => void }) {
  const issue = useIssueReceipt();
  const toast = useToast();
  const [kind, setKind] = useState<'b2c' | 'b2b'>('b2c');
  const [tin, setTin] = useState('');
  const [consumerNo, setConsumerNo] = useState('');
  const [paymentCode, setPaymentCode] = useState<PaymentCode>('CASH');
  const tinError = kind === 'b2b' && tin.trim() !== '' && !/^\d{7,14}$/.test(tin.trim()) ? 'ТТД зөвхөн тоо (7-14 орон) байна' : undefined;

  const submit = async () => {
    if (tinError) return;
    try {
      const r = await issue.mutateAsync({
        invoiceId: inv.id,
        paymentCode,
        ...(kind === 'b2b' && tin.trim() ? { customerTin: tin.trim() } : {}),
        ...(kind === 'b2c' && consumerNo.trim() ? { consumerNo: consumerNo.trim() } : {}),
      });
      if (r.status === 'issued') toast.success('e-barimt хэвлэгдлээ');
      onClose();
    } catch {
      /* issue.error */
    }
  };

  return (
    <Modal
      open
      onClose={issue.isPending ? () => {} : onClose}
      title="e-barimt хэвлэх"
      footer={
        <>
          <Button onClick={onClose} disabled={issue.isPending}>
            Болих
          </Button>
          <Button variant="primary" loading={issue.isPending} disabled={!!tinError} onClick={() => void submit()}>
            Хэвлэх
          </Button>
        </>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Field label="Худалдан авагч" htmlFor="eb-kind">
          <Select id="eb-kind" value={kind} onChange={(e) => setKind(e.target.value as 'b2c' | 'b2b')}>
            <option value="b2c">{ReceiptTypeLabel.B2C_RECEIPT}</option>
            <option value="b2b">{ReceiptTypeLabel.B2B_RECEIPT}</option>
          </Select>
        </Field>
        {kind === 'b2b' ? (
          <Field
            label="Худалдан авагчийн ТТД"
            htmlFor="eb-tin"
            error={tinError}
            hint="Хоосон бол харилцагчийн регистрээр олохыг оролдоно. Олдохгүй бол иргэнд (B2C) хэвлэгдэнэ."
          >
            <Input id="eb-tin" value={tin} invalid={!!tinError} inputMode="numeric" onChange={(e) => setTin(e.target.value)} />
          </Field>
        ) : (
          <Field label="Иргэний е-баримтын дугаар" htmlFor="eb-consumer" hint="Сугалаа, хөнгөлөлтөд (заавал биш)">
            <Input id="eb-consumer" value={consumerNo} maxLength={20} onChange={(e) => setConsumerNo(e.target.value)} />
          </Field>
        )}
        <Field label="Төлбөрийн хэлбэр" htmlFor="eb-pay">
          <Select id="eb-pay" value={paymentCode} onChange={(e) => setPaymentCode(e.target.value as PaymentCode)}>
            {(Object.keys(PaymentCodeLabel) as PaymentCode[]).map((c) => (
              <option key={c} value={c}>
                {PaymentCodeLabel[c]}
              </option>
            ))}
          </Select>
        </Field>
        <ErrorAlert error={issue.error} />
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

/** Борлуулалтын нэхэмжлэхийн e-barimt блок */
export function InvoiceEbarimtCard({ inv, canEdit }: { inv: Invoice; canEdit: boolean }) {
  const q = useReceipts({ sourceId: inv.id, pageSize: 50 });
  const settingsQ = useEbarimtSettings();
  const doReturn = useReturnReceipt();
  const doRetry = useRetryReceipt();
  const toast = useToast();
  const [dialog, setDialog] = useState<'issue' | 'return' | null>(null);

  const receipts: Receipt[] = q.data?.items ?? [];
  const active = receipts.find((r) => r.status !== 'returned');
  const history = receipts.filter((r) => r.status === 'returned');
  const enabled = settingsQ.data?.enabled ?? false;

  const retry = async (r: Receipt) => {
    doRetry.reset();
    try {
      const res = await doRetry.mutateAsync(r.id);
      if (res.status === 'issued') toast.success('Баримт амжилттай хэвлэгдлээ');
    } catch {
      /* doRetry.error */
    }
  };
  const doConfirmReturn = async () => {
    if (!active) return;
    try {
      await doReturn.mutateAsync(active.id);
      toast.success('Баримт буцаагдлаа');
      setDialog(null);
    } catch {
      /* dialog дотор */
    }
  };

  return (
    <Card className="mt-4">
      <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-800">
          e-barimt
          {active && <ReceiptStatusBadge status={active.status} />}
        </h2>
        <div className="flex gap-2">
          {canEdit && active?.status === 'issued' && (
            <Button
              size="sm"
              icon={<Undo2 className="size-3.5" />}
              onClick={() => {
                doReturn.reset();
                setDialog('return');
              }}
            >
              Буцаах
            </Button>
          )}
          {canEdit && active?.status === 'failed' && (
            <Button size="sm" icon={<RefreshCw className="size-3.5" />} loading={doRetry.isPending} onClick={() => void retry(active)}>
              Дахин илгээх
            </Button>
          )}
          {canEdit && !active && inv.status === 'posted' && (
            <Button
              size="sm"
              variant="primary"
              icon={<ReceiptIcon className="size-3.5" />}
              disabled={!enabled}
              title={enabled ? undefined : 'e-barimt идэвхжээгүй байна'}
              onClick={() => setDialog('issue')}
            >
              e-barimt хэвлэх
            </Button>
          )}
        </div>
      </div>
      <div className="space-y-3 px-3 py-3">
        {q.isLoading ? (
          <p className="text-sm text-slate-500">Ачаалж байна…</p>
        ) : q.error ? (
          <ErrorAlert error={q.error} onRetry={() => void q.refetch()} />
        ) : !active ? (
          <p className="text-sm text-slate-500">
            {inv.status === 'cancelled' ? 'Нэхэмжлэх цуцлагдсан.' : 'e-barimt хэвлэгдээгүй байна.'}
            {inv.status === 'posted' && !enabled && !settingsQ.isLoading && (
              <>
                {' '}
                <Link to="/settings/ebarimt" className="text-blue-700 underline">
                  Тохиргоо хэсгээс идэвхжүүлнэ үү.
                </Link>
              </>
            )}
          </p>
        ) : (
          <>
            <p className="text-xs text-slate-500">
              {ReceiptTypeLabel[active.type]}
              {active.customerTin && ` · ТТД ${active.customerTin}`}
              {active.issuedAt && ` · ${formatDateTime(active.issuedAt)}`}
              {` · оролдлого: ${active.attempts}`}
            </p>
            {active.status === 'failed' && <ErrorAlert error={active.error ?? 'PosAPI алдаа'} title="Баримт хэвлэгдсэнгүй" />}
            {active.status === 'issued' && <ReceiptIdentifiers receipt={active} />}
            <ErrorAlert error={doRetry.error} />
          </>
        )}
        {history.length > 0 && (
          <div className="border-t border-slate-100 pt-2 text-xs text-slate-500">
            Буцаагдсан баримт:{' '}
            {history.map((r) => (
              <span key={r.id} className="mr-3 font-mono">
                {r.ddtd ?? '—'}
              </span>
            ))}
          </div>
        )}
      </div>

      {dialog === 'issue' && <IssueDialog inv={inv} onClose={() => setDialog(null)} />}
      <ConfirmDialog
        open={dialog === 'return'}
        title="Баримт буцаах"
        confirmLabel="Буцаах"
        tone="danger"
        loading={doReturn.isPending}
        error={doReturn.error}
        onConfirm={() => void doConfirmReturn()}
        onClose={() => setDialog(null)}
      >
        <p>e-barimt баримтыг ТЕГ-д буцаах уу?</p>
      </ConfirmDialog>
    </Card>
  );
}
