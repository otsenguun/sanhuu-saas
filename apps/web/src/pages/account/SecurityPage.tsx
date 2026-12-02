import { useEffect, useState, type FormEvent } from 'react';
import QRCode from 'qrcode';
import { Copy, Download, ShieldCheck, ShieldOff } from 'lucide-react';
import { MFA_RECOVERY_CODE_COUNT } from '@sanhuu/shared';
import {
  useDisableMfa,
  useEnableMfa,
  useMfaStatus,
  useRegenerateRecoveryCodes,
  useSetupMfa,
} from '@/api/hooks';
import { Badge, Button, Card, ErrorAlert, Field, InfoAlert, Input, Modal, PageHeader, PageLoader } from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { formatDateTime } from '@/lib/dates';
import { isPlausibleMfaCode } from '@/lib/login-mfa';
import { ChangePasswordCard } from './ChangePasswordCard';

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function downloadTxt(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** Сэргээх кодууд — нэг удаа л харагдана */
function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const toast = useToast();
  const text = codes.join('\n');
  return (
    <div className="space-y-3">
      <InfoAlert tone="amber">
        <b>Эдгээр кодыг одоо хадгалаарай — дахин харагдахгүй.</b> Утсаа алдсан үед нэвтрэхэд код тус бүрийг нэг удаа ашиглана. Аюулгүй газар (нууц үгийн
        менежер, цаасан дээр) хадгална уу.
      </InfoAlert>
      <ul className="grid grid-cols-2 gap-2 rounded-md border border-slate-200 bg-slate-50 p-3 font-mono text-sm">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button
          icon={<Copy className="size-4" />}
          onClick={async () => (await copyText(text)) ? toast.success('Хуулагдлаа') : toast.error('Хуулах боломжгүй байна')}
        >
          Хуулах
        </Button>
        <Button icon={<Download className="size-4" />} onClick={() => downloadTxt('sanhuu-recovery-codes.txt', `Sanhuu сэргээх кодууд\n\n${text}\n`)}>
          .txt татах
        </Button>
        <Button variant="primary" className="ml-auto" onClick={onDone}>
          Хадгалсан, дуусгах
        </Button>
      </div>
    </div>
  );
}

function SetupDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const setup = useSetupMfa();
  const enable = useEnableMfa();
  const [qr, setQr] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const { reset: resetSetup, mutate: startSetup } = setup;

  useEffect(() => {
    if (!open) return;
    setQr(null);
    setCode('');
    setCodes(null);
    startSetup();
    return () => resetSetup();
  }, [open, startSetup, resetSetup]);

  const otpauthUrl = setup.data?.otpauthUrl;
  useEffect(() => {
    if (!otpauthUrl) return;
    let cancelled = false;
    void QRCode.toDataURL(otpauthUrl, { width: 200, margin: 1 }).then((u) => !cancelled && setQr(u));
    return () => {
      cancelled = true;
    };
  }, [otpauthUrl]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await enable.mutateAsync({ code: code.trim() });
      setCodes(res.recoveryCodes);
    } catch {
      /* enable.error-оор харуулна */
    }
  };

  // Сэргээх кодыг харуулж байхад (нэг удаа) санамсаргүй хаахгүй
  const closeGuard = codes ? () => {} : onClose;

  return (
    <Modal open={open} onClose={closeGuard} title={codes ? 'Сэргээх кодууд' : '2FA тохируулах'} size="md">
      {codes ? (
        <RecoveryCodes codes={codes} onDone={onClose} />
      ) : setup.error ? (
        <ErrorAlert error={setup.error} onRetry={() => startSetup()} />
      ) : !setup.data ? (
        <PageLoader />
      ) : (
        <form onSubmit={submit} className="space-y-4" noValidate>
          <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-700">
            <li>Google Authenticator, Authy зэрэг аппаар доорх QR кодыг уншуулна.</li>
            <li>Аппын харуулсан 6 оронтой кодыг оруулна.</li>
          </ol>
          <div className="flex flex-wrap items-center gap-4">
            {qr ? (
              <img src={qr} alt="2FA QR код" width={200} height={200} className="rounded border border-slate-200" />
            ) : (
              <div className="size-[200px] animate-pulse rounded bg-slate-100" />
            )}
            <div className="min-w-0 text-sm">
              <div className="text-xs text-slate-500">QR уншуулах боломжгүй бол түлхүүрийг гараар оруулна:</div>
              <code className="mt-1 block font-mono text-sm break-all select-all">{setup.data.secret}</code>
            </div>
          </div>
          <Field label="Баталгаажуулах код" htmlFor="setup-code" hint="6 оронтой тоо">
            <Input id="setup-code" inputMode="numeric" autoComplete="one-time-code" maxLength={20} value={code} onChange={(e) => setCode(e.target.value)} data-autofocus />
          </Field>
          <ErrorAlert error={enable.error} />
          <div className="flex justify-end gap-2">
            <Button onClick={onClose}>Болих</Button>
            <Button type="submit" variant="primary" loading={enable.isPending} disabled={!isPlausibleMfaCode(code)}>
              Идэвхжүүлэх
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

function DisableDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const disable = useDisableMfa();
  const toast = useToast();
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const { reset } = disable;
  useEffect(() => {
    if (open) {
      setPassword('');
      setCode('');
      reset();
    }
  }, [open, reset]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await disable.mutateAsync({ password, code: code.trim() });
      toast.success('2FA идэвхгүй боллоо');
      onClose();
    } catch {
      /* disable.error */
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="2FA идэвхгүй болгох" size="sm">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Нууц үг" htmlFor="dis-pass">
          <Input id="dis-pass" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <Field label="Баталгаажуулах код" htmlFor="dis-code" hint="Аппын 6 оронтой код эсвэл сэргээх код">
          <Input id="dis-code" autoComplete="one-time-code" maxLength={20} value={code} onChange={(e) => setCode(e.target.value)} />
        </Field>
        <ErrorAlert error={disable.error} />
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Болих</Button>
          <Button type="submit" variant="danger" loading={disable.isPending} disabled={!password || !isPlausibleMfaCode(code)}>
            Идэвхгүй болгох
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function RegenerateDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const regen = useRegenerateRecoveryCodes();
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const { reset } = regen;
  useEffect(() => {
    if (open) {
      setCode('');
      setCodes(null);
      reset();
    }
  }, [open, reset]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await regen.mutateAsync({ code: code.trim() });
      setCodes(res.recoveryCodes);
    } catch {
      /* regen.error */
    }
  };

  return (
    <Modal open={open} onClose={codes ? () => {} : onClose} title="Сэргээх код шинэчлэх" size="md">
      {codes ? (
        <RecoveryCodes codes={codes} onDone={onClose} />
      ) : (
        <form onSubmit={submit} className="space-y-4" noValidate>
          <InfoAlert tone="amber">Шинэ {MFA_RECOVERY_CODE_COUNT} код үүсэж, хуучин кодууд хүчингүй болно.</InfoAlert>
          <Field label="Баталгаажуулах код" htmlFor="regen-code" hint="Аппын 6 оронтой код">
            <Input id="regen-code" inputMode="numeric" autoComplete="one-time-code" maxLength={20} value={code} onChange={(e) => setCode(e.target.value)} />
          </Field>
          <ErrorAlert error={regen.error} />
          <div className="flex justify-end gap-2">
            <Button onClick={onClose}>Болих</Button>
            <Button type="submit" variant="primary" loading={regen.isPending} disabled={!isPlausibleMfaCode(code)}>
              Шинэ код үүсгэх
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

export function SecurityPage() {
  const q = useMfaStatus();
  const [dialog, setDialog] = useState<'setup' | 'disable' | 'regen' | null>(null);
  const close = () => setDialog(null);

  return (
    <div className="max-w-2xl">
      <PageHeader title="Бүртгэлийн аюулгүй байдал" subtitle="Хоёр шатлалт баталгаажуулалт (2FA) — нэвтрэхдээ нууц үгээс гадна аппын код шаардана." />
      {q.isLoading ? (
        <PageLoader />
      ) : q.error ? (
        <ErrorAlert error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        q.data && (
          <Card className="p-5">
            <div className="flex flex-wrap items-center gap-3">
              {q.data.enabled ? <ShieldCheck className="size-6 text-emerald-600" /> : <ShieldOff className="size-6 text-slate-400" />}
              <div className="flex-1">
                <div className="flex items-center gap-2 font-medium text-slate-900">
                  2FA
                  <Badge tone={q.data.enabled ? 'green' : 'gray'}>{q.data.enabled ? 'Идэвхтэй' : 'Идэвхгүй'}</Badge>
                </div>
                {q.data.enabled ? (
                  <div className="text-sm text-slate-500">
                    {q.data.enabledAt && <>Идэвхжүүлсэн: {formatDateTime(q.data.enabledAt)} · </>}
                    Үлдсэн сэргээх код: <b>{q.data.recoveryCodesRemaining}</b>
                  </div>
                ) : (
                  <div className="text-sm text-slate-500">Бүртгэлээ хамгаалахын тулд 2FA идэвхжүүлэхийг зөвлөж байна.</div>
                )}
              </div>
              {q.data.enabled ? (
                <div className="flex gap-2">
                  <Button onClick={() => setDialog('regen')}>Сэргээх код шинэчлэх</Button>
                  <Button variant="danger" onClick={() => setDialog('disable')}>
                    Идэвхгүй болгох
                  </Button>
                </div>
              ) : (
                <Button variant="primary" onClick={() => setDialog('setup')}>
                  2FA идэвхжүүлэх
                </Button>
              )}
            </div>
            {q.data.enabled && q.data.recoveryCodesRemaining <= 2 && (
              <InfoAlert tone="amber" className="mt-4">
                Сэргээх код цөөхөн үлдсэн байна. Шинэ код үүсгэхийг зөвлөж байна.
              </InfoAlert>
            )}
          </Card>
        )
      )}
      <ChangePasswordCard />
      <SetupDialog open={dialog === 'setup'} onClose={close} />
      <DisableDialog open={dialog === 'disable'} onClose={close} />
      <RegenerateDialog open={dialog === 'regen'} onClose={close} />
    </div>
  );
}
