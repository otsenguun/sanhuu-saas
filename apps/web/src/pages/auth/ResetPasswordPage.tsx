import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useResetPassword } from '@/api/hooks';
import { isApiError } from '@/api/errors';
import { useSession } from '@/auth/session-context';
import { Button, ErrorAlert, Field, InfoAlert, Input } from '@/components/ui';
import { extractResetToken, ResetPasswordForm } from '@/lib/password';
import { AuthLayout } from './AuthLayout';

function RequestNew({ message }: { message: string }) {
  return (
    <AuthLayout title="Нууц үг сэргээх">
      <div className="space-y-4">
        <InfoAlert tone="amber">{message}</InfoAlert>
        <Link to="/forgot-password" className="block text-center text-sm font-medium text-blue-700 hover:underline">
          Шинэ холбоос авах
        </Link>
      </div>
    </AuthLayout>
  );
}

export function ResetPasswordPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { status, logout } = useSession();
  // Токеныг зөвхөн энд (state-д) барина; URL-аас арилгана (түүх/referrer-т үлдэхгүй)
  const [token] = useState(() => extractResetToken(location.search));
  const reset = useResetPassword();
  const [done, setDone] = useState(false);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ResetPasswordForm>({ resolver: zodResolver(ResetPasswordForm), defaultValues: { password: '', confirmPassword: '' } });

  useEffect(() => {
    if (location.search) void navigate({ pathname: location.pathname }, { replace: true });
  }, [location.search, location.pathname, navigate]);

  if (!token) return <RequestNew message="Сэргээх холбоос буруу байна. Имэйлээр ирсэн холбоосоор дахин орно уу эсвэл шинээр хүсэлт илгээнэ үү." />;
  if (isApiError(reset.error, 400)) return <RequestNew message="Холбоос буруу, хугацаа дууссан эсвэл аль хэдийн ашиглагдсан байна." />;

  if (done) {
    return (
      <AuthLayout title="Нууц үг шинэчлэгдлээ">
        <div className="space-y-4">
          <InfoAlert>Нууц үг амжилттай солигдлоо. Бүх төхөөрөмжөөс гарсан тул шинэ нууц үгээрээ дахин нэвтэрнэ үү.</InfoAlert>
          <Link to="/login" className="block text-center text-sm font-medium text-blue-700 hover:underline">
            Нэвтрэх
          </Link>
        </div>
      </AuthLayout>
    );
  }

  const onSubmit = handleSubmit(async ({ password }) => {
    try {
      await reset.mutateAsync({ token, password });
      // Серверт бүх сесс хүчингүй болсон — энэ төхөөрөмжийн нэвтэрсэн төлвийг цэвэрлэнэ
      if (status === 'authenticated') await logout().catch(() => {});
      setDone(true);
    } catch {
      /* reset.error */
    }
  });

  return (
    <AuthLayout title="Шинэ нууц үг тохируулах" subtitle="Хамгийн багадаа 8 тэмдэгт">
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <Field label="Шинэ нууц үг" htmlFor="password" error={errors.password?.message} required>
          <Input id="password" type="password" autoComplete="new-password" autoFocus invalid={!!errors.password} {...register('password')} />
        </Field>
        <Field label="Нууц үг давтах" htmlFor="confirmPassword" error={errors.confirmPassword?.message} required>
          <Input id="confirmPassword" type="password" autoComplete="new-password" invalid={!!errors.confirmPassword} {...register('confirmPassword')} />
        </Field>
        <ErrorAlert error={reset.error} />
        <Button type="submit" variant="primary" className="w-full" loading={reset.isPending}>
          Нууц үг солих
        </Button>
      </form>
    </AuthLayout>
  );
}
