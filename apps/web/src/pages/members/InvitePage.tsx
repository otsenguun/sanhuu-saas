import type { ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { CompanyRoleLabel } from '@sanhuu/shared';
import { useAcceptInvitation, useInvitationPreview } from '@/api/hooks';
import { isApiError } from '@/api/errors';
import { FullPageLoader } from '@/auth/guards';
import { useSession } from '@/auth/session-context';
import { Button, ErrorAlert, InfoAlert, LinkButton } from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { formatDateTime } from '@/lib/dates';
import { invitePath, returnToState } from '@/lib/invite';
import { AuthLayout } from '@/pages/auth/AuthLayout';

/** /invite/:token — урилга хүлээн авах. Нэвтрээгүй бол login/register руу явж, дараа нь энд буцна. */
export function InvitePage() {
  const { token = '' } = useParams();
  const { status, user, logout } = useSession();
  const navigate = useNavigate();
  const toast = useToast();
  const preview = useInvitationPreview(token);
  const accept = useAcceptInvitation();
  const state = returnToState(invitePath(token));

  if (status === 'loading') return <FullPageLoader />;

  if (status === 'anonymous') {
    return (
      <AuthLayout title="Компанийн урилга" subtitle="Урилгыг хүлээн авахын тулд нэвтэрнэ үү">
        <div className="space-y-3">
          <LinkButton variant="primary" className="w-full" to="/login" state={state}>
            Нэвтрэх
          </LinkButton>
          <LinkButton className="w-full" to="/register" state={state}>
            Бүртгүүлэх
          </LinkButton>
        </div>
      </AuthLayout>
    );
  }

  const done = (body: ReactNode) => (
    <AuthLayout title="Компанийн урилга">
      {body}
      <div className="mt-4 text-center">
        <Link to="/" className="text-sm font-medium text-blue-700 hover:underline">
          Нүүр хуудас руу
        </Link>
      </div>
    </AuthLayout>
  );

  if (preview.isLoading) return <FullPageLoader />;
  if (preview.error) {
    const err = preview.error;
    const msg = isApiError(err, 404)
      ? 'Урилга олдсонгүй. Линкээ шалгана уу.'
      : isApiError(err, 410)
        ? 'Урилгын хугацаа дууссан, цуцлагдсан эсвэл аль хэдийн ашиглагдсан байна. Эзэмшигчээс шинэ урилга хүснэ үү.'
        : isApiError(err, 403)
          ? 'Энэ урилгыг хүлээн авах эрх танд байхгүй.'
          : null;
    return done(<ErrorAlert error={msg ?? err} onRetry={msg ? undefined : () => void preview.refetch()} />);
  }

  const p = preview.data;
  if (!p) return null;

  const onAccept = async () => {
    try {
      await accept.mutateAsync(token);
      toast.success(`«${p.companyName}» компанид нэгдлээ`);
      navigate('/', { replace: true });
    } catch {
      /* accept.error-оор харуулна */
    }
  };

  return (
    <AuthLayout title="Компанийн урилга" subtitle={`${p.invitedByName} таныг урьсан байна`}>
      <dl className="mb-4 space-y-1.5 rounded-md border border-slate-200 bg-slate-50 p-3 text-sm">
        <div className="flex justify-between gap-3">
          <dt className="text-slate-500">Компани</dt>
          <dd className="font-medium text-slate-900">{p.companyName}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-slate-500">Эрх</dt>
          <dd className="font-medium text-slate-900">{CompanyRoleLabel[p.role]}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-slate-500">Урьсан</dt>
          <dd className="text-slate-900">{p.invitedByName}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-slate-500">Дуусах хугацаа</dt>
          <dd className="text-slate-900">{formatDateTime(p.expiresAt)}</dd>
        </div>
      </dl>
      {!p.emailMatches && (
        <InfoAlert tone="amber" className="mb-4">
          <div>
            Энэ урилга <b>{p.email}</b> хаягт зориулагдсан. Та одоо <b>{user?.email}</b> хаягаар нэвтэрсэн байна — зөв хаягаараа дахин нэвтэрнэ үү.
          </div>
          <button
            type="button"
            className="mt-1 font-medium underline hover:no-underline"
            onClick={async () => {
              await logout();
              navigate('/login', { replace: true, state });
            }}
          >
            Гарч, өөр хаягаар нэвтрэх
          </button>
        </InfoAlert>
      )}
      <ErrorAlert
        error={
          accept.error
            ? isApiError(accept.error, 403)
              ? `Таны имэйл урилгын имэйлтэй таарахгүй байна (${p.email}).`
              : accept.error
            : null
        }
        className="mb-4"
      />
      <Button variant="primary" className="w-full" onClick={onAccept} loading={accept.isPending} disabled={!p.emailMatches}>
        Урилгыг хүлээн авах
      </Button>
    </AuthLayout>
  );
}
