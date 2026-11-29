import { useState } from 'react';
import { Link } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { LoginInput } from '@sanhuu/shared';
import { isMockApi } from '@/api';
import { resetMockData } from '@/api/mock/mock-api';
import { DEMO_USER } from '@/api/mock/seed';
import { useSession } from '@/auth/session-context';
import { Button, ErrorAlert, Field, InfoAlert, Input } from '@/components/ui';
import { AuthLayout } from './AuthLayout';

export function LoginPage() {
  const { login } = useSession();
  const [error, setError] = useState<unknown>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginInput>({
    resolver: zodResolver(LoginInput),
    defaultValues: isMockApi ? { email: DEMO_USER.email, password: DEMO_USER.password } : { email: '', password: '' },
  });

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
      {isMockApi && (
        <InfoAlert className="mt-4 text-xs" tone="amber">
          <div>
            Туршилтын горим. Демо хэрэглэгч: <b>{DEMO_USER.email}</b> / <b>{DEMO_USER.password}</b>
          </div>
          <button
            type="button"
            className="mt-1 font-medium underline hover:no-underline"
            onClick={() => {
              resetMockData();
              window.location.reload();
            }}
          >
            Демо өгөгдлийг анхны байдалд оруулах
          </button>
        </InfoAlert>
      )}
    </AuthLayout>
  );
}
