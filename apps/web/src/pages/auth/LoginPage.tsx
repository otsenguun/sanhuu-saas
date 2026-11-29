import { lazy, Suspense, useCallback, useState } from 'react';
import { Link } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { LoginInput } from '@sanhuu/shared';
import { useSession } from '@/auth/session-context';
import { Button, ErrorAlert, Field, Input } from '@/components/ui';
import { AuthLayout } from './AuthLayout';

/** Mock горимын тусламж — production build-д (VITE_API_MOCK!=true) огт орохгүй */
const MockLoginHint = import.meta.env.VITE_API_MOCK === 'true' ? lazy(() => import('@/api/mock/MockLoginHint')) : null;

export function LoginPage() {
  const { login } = useSession();
  const [error, setError] = useState<unknown>(null);
  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<LoginInput>({
    resolver: zodResolver(LoginInput),
    defaultValues: { email: '', password: '' },
  });
  const fillDemo = useCallback(
    (email: string, password: string) => {
      setValue('email', email);
      setValue('password', password);
    },
    [setValue],
  );

  const onSubmit = handleSubmit(async (values) => {
    setError(null);
    try {
      await login(values);
      // Чиглүүлэлтийг PublicOnly хийнэ
    } catch (e) {
      setError(e);
    }
  });

  return (
    <AuthLayout
      title="Нэвтрэх"
      subtitle="Бүртгэлтэй имэйл хаяг, нууц үгээ оруулна уу"
      footer={
        <>
          Бүртгэлгүй юу?{' '}
          <Link to="/register" className="font-medium text-blue-700 hover:underline">
            Бүртгүүлэх
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <Field label="Имэйл" htmlFor="email" error={errors.email?.message}>
          <Input id="email" type="email" autoComplete="email" autoFocus invalid={!!errors.email} {...register('email')} />
        </Field>
        <Field label="Нууц үг" htmlFor="password" error={errors.password?.message}>
          <Input id="password" type="password" autoComplete="current-password" invalid={!!errors.password} {...register('password')} />
        </Field>
        <ErrorAlert error={error} />
        <Button type="submit" variant="primary" className="w-full" loading={isSubmitting}>
          Нэвтрэх
        </Button>
      </form>
      {MockLoginHint && (
        <Suspense fallback={null}>
          <MockLoginHint onFill={fillDemo} />
        </Suspense>
      )}
    </AuthLayout>
  );
}
