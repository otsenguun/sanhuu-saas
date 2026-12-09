import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ArrowLeft, Ban, CircleCheck, LogOut, Pencil, Play, Trash, Undo2 } from 'lucide-react';
import {
  ActivateAssetInput,
  DepreciationMethodLabel,
  DisposalType,
  DisposalTypeLabel,
  DisposeAssetInput,
  type Account,
  type Asset,
} from '@sanhuu/shared';
import {
  useAccounts,
  useActivateAsset,
  useAsset,
  useAssetSchedule,
  useCancelAssetDisposal,
  useCurrentCompany,
  useDeleteAsset,
  useDisposeAsset,
} from '@/api/hooks';
import { AccountPicker } from '@/components/AccountPicker';
import { AssetStatusBadge, EntryLink, FaHead, InfoItem } from '@/components/fixed-assets';
import { Amount } from '@/components/ledger';
import { MoneyInput } from '@/components/MoneyInput';
import { PartnerPicker } from '@/components/PartnerPicker';
import { Badge, Button, Card, ConfirmDialog, ErrorAlert, Field, Input, LinkButton, Modal, PageHeader, PageLoader, Select } from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { isPostableAccount } from '@/lib/account-tree';
import { formatDate, isValidIsoDate, today } from '@/lib/dates';
import { disposalGainLoss, yearsHint } from '@/lib/fixed-assets';
import { canWriteInvoicing } from '@/lib/permissions';

/* ---------------- Ашиглалтад оруулах ---------------- */

function ActivateDialog({ asset, accounts, onClose }: { asset: Asset; accounts: Account[]; onClose: () => void }) {
  const activate = useActivateAsset();
  const toast = useToast();
  const [posting, setPosting] = useState<'journal' | 'none'>('journal');
  const [counter, setCounter] = useState('');
  const [partnerId, setPartnerId] = useState('');
  const [partnerLabel, setPartnerLabel] = useState<string | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const postable = useMemo(() => accounts.filter(isPostableAccount), [accounts]);

  const submit = async () => {
    setShowErrors(true);
    const parsed = ActivateAssetInput.safeParse({ acquisitionPosting: posting, counterAccountId: posting === 'journal' ? counter || null : null, partnerId: posting === 'journal' ? partnerId || null : null });
    if (!parsed.success) return;
    try {
      await activate.mutateAsync({ id: asset.id, input: parsed.data });
      toast.success('Хөрөнгө ашиглалтад орлоо');
      onClose();
    } catch {
      /* activate.error */
    }
  };

  return (
    <Modal
      open
      onClose={activate.isPending ? () => {} : onClose}
      title="Ашиглалтад оруулах"
      footer={
        <>
          <Button onClick={onClose} disabled={activate.isPending}>
            Болих
          </Button>
          <Button variant="success" icon={<Play className="size-4" />} loading={activate.isPending} onClick={() => void submit()}>
            Ашиглалтад оруулах
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Олж авсан бичилт" htmlFor="act-posting">
          <Select id="act-posting" value={posting} onChange={(e) => setPosting(e.target.value as 'journal' | 'none')}>
            <option value="journal">Журнал үүсгэх (Дт хөрөнгийн данс / Кт харьцсан данс)</option>
            <option value="none">Ерөнхий дэвтэрт аль хэдийн бүртгэгдсэн (нэхэмжлэх, эхний үлдэгдэл)</option>
          </Select>
        </Field>
        {posting === 'journal' ? (
          <>
            <p className="text-sm text-slate-600">
              {formatDate(asset.acquisitionDate)} огноогоор <Amount value={asset.cost} /> дүнтэй журнал бичигдэнэ.
            </p>
            <Field label="Харьцсан данс (Кт)" htmlFor="act-counter" required error={showErrors && !counter ? 'Харьцсан данс сонгоно уу' : undefined} hint="Дансны өглөг, харилцах г.м.">
              <AccountPicker id="act-counter" options={postable} allAccounts={accounts} value={counter} invalid={showErrors && !counter} onChange={setCounter} className="h-9" />
            </Field>
            <Field label="Харилцагч" htmlFor="act-partner">
              <PartnerPicker id="act-partner" value={partnerId} label={partnerLabel} onChange={(p) => { setPartnerId(p?.id ?? ''); setPartnerLabel(p?.name ?? null); }} />
            </Field>
          </>
        ) : (
          <p className="text-sm text-slate-600">Журнал үүсэхгүй, хөрөнгө зөвхөн элэгдлийн бүртгэлд орно.</p>
        )}
        <ErrorAlert error={activate.error} />
      </div>
    </Modal>
  );
}

/* ---------------- Данснаас хасах ---------------- */

function DisposeDialog({ asset, accounts, onClose }: { asset: Asset; accounts: Account[]; onClose: () => void }) {
  const dispose = useDisposeAsset();
  const toast = useToast();
  const [type, setType] = useState<DisposalType>('sale');
  const [date, setDate] = useState(today() >= asset.inServiceDate ? today() : asset.inServiceDate);
  const [proceeds, setProceeds] = useState('');
  const [account, setAccount] = useState('');
  const [partnerId, setPartnerId] = useState('');
  const [partnerLabel, setPartnerLabel] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [showErrors, setShowErrors] = useState(false);
  const postable = useMemo(() => accounts.filter(isPostableAccount), [accounts]);
  const assetAccounts = useMemo(() => postable.filter((a) => a.type === 'asset'), [postable]);

  const gainLoss = disposalGainLoss(asset.netBookValue, proceeds, type);
  const parsed = DisposeAssetInput.safeParse({
    date,
    type,
    proceeds: type === 'sale' ? Number(proceeds || 0).toFixed(2) : '0.00',
    proceedsAccountId: type === 'sale' ? account || null : null,
    partnerId: type === 'sale' ? partnerId || null : null,
    reason,
  });
  const dateError = !isValidIsoDate(date) ? 'Огноо буруу байна' : date < asset.inServiceDate ? 'Огноо ашиглалтад орсон огнооноос өмнө байж болохгүй' : undefined;
  const issue = (path: string) => (showErrors && !parsed.success ? parsed.error.issues.find((i) => i.path[0] === path)?.message : undefined);

  const submit = async () => {
    setShowErrors(true);
    if (!parsed.success || dateError) return;
    try {
      await dispose.mutateAsync({ id: asset.id, input: parsed.data });
      toast.success('Хөрөнгө данснаас хасагдлаа');
      onClose();
    } catch {
      /* dispose.error */
    }
  };

  const gl = Number(gainLoss);

  return (
    <Modal
      open
      onClose={dispose.isPending ? () => {} : onClose}
      title="Хөрөнгө данснаас хасах"
      footer={
        <>
          <Button onClick={onClose} disabled={dispose.isPending}>
            Болих
          </Button>
          <Button variant="danger" icon={<LogOut className="size-4" />} loading={dispose.isPending} onClick={() => void submit()}>
            Данснаас хасах
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Төрөл" htmlFor="disp-type">
            <Select id="disp-type" value={type} onChange={(e) => setType(e.target.value as DisposalType)}>
              {DisposalType.options.map((t) => (
                <option key={t} value={t}>
                  {DisposalTypeLabel[t]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Огноо" htmlFor="disp-date" required error={dateError}>
            <Input id="disp-date" type="date" value={date} min={asset.inServiceDate} invalid={!!dateError} onChange={(e) => setDate(e.target.value)} />
          </Field>
        </div>
        {type === 'sale' && (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Борлуулсан үнэ (НӨАТ-гүй)" htmlFor="disp-proceeds" required error={issue('proceeds')}>
                <MoneyInput id="disp-proceeds" value={proceeds} invalid={!!issue('proceeds')} className="h-9 w-full rounded-md border border-slate-300 px-2.5 text-right text-sm tabular-nums" onValueChange={setProceeds} />
              </Field>
              <Field label="Орлого орох данс (Дт)" htmlFor="disp-account" required error={issue('proceedsAccountId')} hint="Авлага, касс, харилцах">
                <AccountPicker id="disp-account" options={assetAccounts} allAccounts={accounts} value={account} invalid={!!issue('proceedsAccountId')} onChange={setAccount} className="h-9" />
              </Field>
            </div>
            <Field label="Харилцагч" htmlFor="disp-partner">
              <PartnerPicker id="disp-partner" value={partnerId} label={partnerLabel} onChange={(p) => { setPartnerId(p?.id ?? ''); setPartnerLabel(p?.name ?? null); }} />
            </Field>
          </>
        )}
        <Field label="Шалтгаан" htmlFor="disp-reason">
          <Input id="disp-reason" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <dl className="grid grid-cols-3 gap-3 rounded-md bg-slate-50 p-3 text-sm">
          <div>
            <dt className="text-xs text-slate-500">Цэвэр дүн (NBV)</dt>
            <dd><Amount value={asset.netBookValue} /></dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Борлуулсан үнэ</dt>
            <dd><Amount value={type === 'sale' ? Number(proceeds || 0).toFixed(2) : '0.00'} /></dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">{gl >= 0 ? 'Олз' : 'Гарз'}</dt>
            <dd className={gl >= 0 ? 'font-medium text-emerald-700' : 'font-medium text-red-600'}>
              <Amount value={gainLoss} className={gl >= 0 ? 'text-emerald-700' : undefined} />
            </dd>
          </div>
        </dl>
        <p className="text-xs text-slate-500">Данснаас хасах сарын өмнөх сар хүртэл элэгдэл бодогдсон байх ёстой.</p>
        <ErrorAlert error={dispose.error} />
      </div>
    </Modal>
  );
}

function CancelDisposalDialog({ asset, onClose }: { asset: Asset; onClose: () => void }) {
  const cancel = useCancelAssetDisposal();
  const toast = useToast();
  const min = asset.disposal!.date;
  const [date, setDate] = useState(today() >= min ? today() : min);
  const dateError = !isValidIsoDate(date) ? 'Огноо буруу байна' : date < min ? 'Огноо данснаас хассан огнооноос өмнө байж болохгүй' : undefined;
  const submit = async () => {
    if (dateError) return;
    try {
      await cancel.mutateAsync({ id: asset.id, input: { date } });
      toast.success('Данснаас хасалт цуцлагдлаа');
      onClose();
    } catch {
      /* cancel.error */
    }
  };
  return (
    <Modal
      open
      onClose={cancel.isPending ? () => {} : onClose}
      title="Данснаас хасалт цуцлах"
      footer={
        <>
          <Button onClick={onClose} disabled={cancel.isPending}>
            Болих
          </Button>
          <Button variant="danger" icon={<Undo2 className="size-4" />} loading={cancel.isPending} disabled={!!dateError} onClick={() => void submit()}>
            Цуцлах
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-slate-600">Данснаас хасалтын журнал сторно болж, хөрөнгө дахин ашиглалтад орно. Хассан сараас хойш элэгдлийн тооцоо хийгдсэн бол цуцлах боломжгүй.</p>
        <Field label="Сторно огноо" htmlFor="cd-date" required error={dateError}>
          <Input id="cd-date" type="date" className="w-44" value={date} min={min} invalid={!!dateError} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <ErrorAlert error={cancel.error} />
      </div>
    </Modal>
  );
}

/* ---------------- Хуудас ---------------- */

export function AssetDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { company } = useCurrentCompany();
  const canEdit = canWriteInvoicing(company?.role);
  const { data: asset, isLoading, error, refetch } = useAsset(id);
  const accountsQ = useAccounts();
  const scheduleQ = useAssetSchedule(id);
  const del = useDeleteAsset();
  const [dialog, setDialog] = useState<'activate' | 'dispose' | 'cancel-disposal' | 'delete' | null>(null);

  if (isLoading) return <PageLoader />;
  if (error || !asset) return <ErrorAlert error={error ?? 'Хөрөнгө олдсонгүй'} onRetry={() => void refetch()} />;
  const accounts = accountsQ.data ?? [];
  const rows = scheduleQ.data?.rows ?? [];

  const doDelete = async () => {
    try {
      await del.mutateAsync(asset.id);
      toast.success('Ноорог хөрөнгө устгагдлаа');
      navigate('/fixed-assets/assets', { replace: true });
    } catch {
      /* dialog дотор */
    }
  };

  return (
    <div className="max-w-5xl">
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-3">
            <span className="font-mono">{asset.code}</span> {asset.name}
            <AssetStatusBadge status={asset.status} />
          </span>
        }
        subtitle={asset.category.name}
        back={
          <Link to="/fixed-assets/assets" className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800">
            <ArrowLeft className="size-3.5" /> Хөрөнгийн жагсаалт
          </Link>
        }
        actions={
          canEdit && (
            <>
              {asset.status === 'draft' && (
                <>
                  <Button write variant="danger" icon={<Trash className="size-4" />} onClick={() => { del.reset(); setDialog('delete'); }}>
                    Устгах
                  </Button>
                  <Button write variant="success" icon={<Play className="size-4" />} onClick={() => setDialog('activate')}>
                    Ашиглалтад оруулах
                  </Button>
                </>
              )}
              {asset.status !== 'disposed' && (
                <LinkButton write to={`/fixed-assets/assets/${asset.id}/edit`} icon={<Pencil className="size-4" />}>
                  Засах
                </LinkButton>
              )}
              {asset.status === 'active' && (
                <Button write variant="danger" icon={<LogOut className="size-4" />} onClick={() => setDialog('dispose')}>
                  Данснаас хасах
                </Button>
              )}
              {asset.status === 'disposed' && (
                <Button write variant="danger" icon={<Ban className="size-4" />} onClick={() => setDialog('cancel-disposal')}>
                  Хасалт цуцлах
                </Button>
              )}
            </>
          )
        }
      />

      <Card className="mb-4 p-4">
        <dl className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <InfoItem label="Олж авсан огноо">{formatDate(asset.acquisitionDate)}</InfoItem>
          <InfoItem label="Ашиглалтад орсон">{formatDate(asset.inServiceDate)}</InfoItem>
          <InfoItem label="Элэгдлийн арга">
            {DepreciationMethodLabel[asset.method]}
            {asset.method === 'declining_balance' && ` (×${asset.decliningFactor})`}
          </InfoItem>
          <InfoItem label="Ашиглах хугацаа">
            {asset.usefulLifeMonths} сар <span className="text-xs text-slate-500">({yearsHint(asset.usefulLifeMonths)})</span>
          </InfoItem>
          <InfoItem label="Татварын хугацаа">
            {asset.taxUsefulLifeMonths} сар <span className="text-xs text-slate-500">({yearsHint(asset.taxUsefulLifeMonths)})</span>
          </InfoItem>
          <InfoItem label="Үлдэх өртөг">{Number(asset.salvageValue) > 0 && <Amount value={asset.salvageValue} />}</InfoItem>
          <InfoItem label="Байршил">{asset.location}</InfoItem>
          <InfoItem label="Хариуцсан ажилтан">{asset.responsiblePerson}</InfoItem>
          {asset.openingPeriod && (
            <InfoItem label="Эхний үлдэгдэл">
              {asset.openingPeriod}: <Amount value={asset.openingAccumulatedDepreciation} /> (татвар: <Amount value={asset.openingTaxAccumulatedDepreciation} />)
            </InfoItem>
          )}
          <InfoItem label="Олж авсан журнал">
            {asset.acquisitionEntryId ? <EntryLink id={asset.acquisitionEntryId}>Журнал харах</EntryLink> : asset.status !== 'draft' ? <span className="text-slate-500">Аль хэдийн бүртгэгдсэн</span> : null}
          </InfoItem>
          <InfoItem label="Тайлбар">{asset.description}</InfoItem>
        </dl>
      </Card>

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          ['Анхны өртөг', asset.cost],
          ['Хуримтлагдсан элэгдэл', asset.accumulatedDepreciation],
          ['Цэвэр дүн (NBV)', asset.netBookValue],
          ['Татварын хуримтлагдсан', asset.taxAccumulatedDepreciation],
        ].map(([label, v]) => (
          <Card key={label} className="p-3">
            <div className="text-xs text-slate-500">{label}</div>
            <div className="mt-1 text-lg font-semibold">
              <Amount value={v} />
            </div>
          </Card>
        ))}
      </div>

      {asset.disposal && (
        <Card className="mb-4 p-4">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-800">
            Данснаас хассан <Badge tone="gray">{DisposalTypeLabel[asset.disposal.type]}</Badge>
          </h2>
          <dl className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <InfoItem label="Огноо">{formatDate(asset.disposal.date)}</InfoItem>
            <InfoItem label="Борлуулсан үнэ">{Number(asset.disposal.proceeds) > 0 && <Amount value={asset.disposal.proceeds} />}</InfoItem>
            <InfoItem label="Орлого орсон данс">
              {asset.disposal.proceedsAccount && (
                <>
                  <span className="font-mono text-xs">{asset.disposal.proceedsAccount.code}</span> {asset.disposal.proceedsAccount.name}
                </>
              )}
            </InfoItem>
            <InfoItem label={Number(asset.disposal.gainLoss) >= 0 ? 'Олз' : 'Гарз'}>
              <Amount value={asset.disposal.gainLoss} />
            </InfoItem>
            <InfoItem label="Шалтгаан">{asset.disposal.reason}</InfoItem>
            <InfoItem label="Журнал">
              <EntryLink id={asset.disposal.entryId}>Журнал харах</EntryLink>
            </InfoItem>
          </dl>
        </Card>
      )}

      <Card>
        <h2 className="border-b border-slate-200 px-4 py-3 text-sm font-semibold text-slate-800">Элэгдлийн төлөвлөгөөт хуваарь</h2>
        {scheduleQ.isLoading ? (
          <PageLoader />
        ) : scheduleQ.error ? (
          <ErrorAlert className="m-3" error={scheduleQ.error} onRetry={() => void scheduleQ.refetch()} />
        ) : rows.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-slate-500">Төлөвлөгөөт элэгдэл байхгүй.</p>
        ) : (
          <div className="max-h-96 overflow-auto">
            <table className="w-full text-sm">
              <FaHead>
                <th className="px-3 py-2">Сар</th>
                <th className="px-3 py-2 text-right">Элэгдэл</th>
                <th className="px-3 py-2 text-right">Хуримтлагдсан</th>
                <th className="px-3 py-2 text-right">Цэвэр дүн</th>
                <th className="px-3 py-2 text-right">Татварын элэгдэл</th>
                <th className="px-3 py-2 text-right">Татварын хуримтлал</th>
                <th className="w-28 px-3 py-2">Төлөв</th>
              </FaHead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr key={r.period} className={r.posted ? 'bg-emerald-50/40' : undefined}>
                    <td className="px-3 py-1.5 tabular-nums">{r.period}</td>
                    <td className="px-3 py-1.5 text-right"><Amount value={r.amount} /></td>
                    <td className="px-3 py-1.5 text-right"><Amount value={r.accumulated} /></td>
                    <td className="px-3 py-1.5 text-right"><Amount value={r.netBookValue} /></td>
                    <td className="px-3 py-1.5 text-right"><Amount value={r.taxAmount} /></td>
                    <td className="px-3 py-1.5 text-right"><Amount value={r.taxAccumulated} /></td>
                    <td className="px-3 py-1.5">{r.posted ? <Badge tone="green"><CircleCheck className="mr-1 inline size-3" />Бодогдсон</Badge> : <span className="text-xs text-slate-400">Төлөвлөсөн</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {dialog === 'activate' && <ActivateDialog asset={asset} accounts={accounts} onClose={() => setDialog(null)} />}
      {dialog === 'dispose' && <DisposeDialog asset={asset} accounts={accounts} onClose={() => setDialog(null)} />}
      {dialog === 'cancel-disposal' && <CancelDisposalDialog asset={asset} onClose={() => setDialog(null)} />}
      {dialog === 'delete' && (
        <ConfirmDialog
          open
          title="Ноорог хөрөнгө устгах"
          confirmLabel="Устгах"
          tone="danger"
          loading={del.isPending}
          error={del.error}
          onConfirm={() => void doDelete()}
          onClose={() => setDialog(null)}
        >
          <p>{asset.code} · {asset.name} хөрөнгийг устгах уу?</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
