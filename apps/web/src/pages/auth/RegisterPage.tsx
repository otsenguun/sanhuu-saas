import { useState } from 'react';
import { Link, useLocation } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { RegisterInput } from '@sanhuu/shared';
import { useSession } from '@/auth/session-context';
import { Button, ErrorAlert, Field, Input } from '@/components/ui';
import { AuthLayout } from './AuthLayout';

const RegisterForm = RegisterInput.extend({ confirmPassword: z.string() }).refine((v) => v.password === v.confirmPassword, {
  message: 'Нууц үг таарахгүй байна',
  path: ['confirmPassword'],
});
type RegisterForm = z.infer<typeof RegisterForm>;

export function RegisterPage() {
  const location = useLocation();
  const { register: registerUser } = useSession();
  const [error, setError] = useState<unknown>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterForm>({
    resolver: zodResolver(RegisterForm),
    defaultValues: { fullName: '', email: '', password: '', confirmPassword: '' },
  });

  const onSubmit = handleSubmit(async ({ fullName, email, password }) => {
    setError(null);
    try {
      await registerUser({ fullName, email, password });
      // Шинэ хэрэглэгч компанигүй тул RequireCompany -> /companies руу шилжинэ
    } catch (e) {
      setError(e);
    }
  });

  return (
    <AuthLayout
      title="Бүртгүүлэх"
      subtitle="Шинэ хэрэглэгчийн бүртгэл үүсгэх"
      footer={
        <>
          Бүртгэлтэй юу?{' '}
          <Link to="/login" state={location.state} className="font-medium text-blue-700 hover:underline">
            Нэвтрэх
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <Field label="Овог нэр" htmlFor="fullName" error={errors.fullName?.message} required>
          <Input id="fullName" autoComplete="name" autoFocus invalid={!!errors.fullName} {...register('fullName')} />
        </Field>
        <Field label="Имэйл" htmlFor="email" error={errors.email?.message} required>
          <Input id="email" type="email" autoComplete="email" invalid={!!errors.email} {...register('email')} />
        </Field>
        <Field label="Нууц үг" htmlFor="password" error={errors.password?.message} hint="Хамгийн багадаа 8 тэмдэгт" required>
          <Input id="password" type="password" autoComplete="new-password" invalid={!!errors.password} {...register('password')} />
        </Field>
        <Field label="Нууц үг давтах" htmlFor="confirmPassword" error={errors.confirmPassword?.message} required>
          <Input
            id="confirmPassword"
            type="password"
            autoComplete="new-password"
            invalid={!!errors.confirmPassword}
            {...register('confirmPassword')}
          />
        </Field>
        <ErrorAlert error={error} />
        <Button type="submit" variant="primary" className="w-full" loading={isSubmitting}>
          Бүртгүүлэх
        </Button>
      </form>
    </AuthLayout>
  );
}
