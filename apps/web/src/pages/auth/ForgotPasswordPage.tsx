import { useState } from 'react';
import { Link } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { ForgotPasswordInput, PASSWORD_RESET_TTL_MINUTES } from '@sanhuu/shared';
import { useForgotPassword } from '@/api/hooks';
import { Button, ErrorAlert, Field, InfoAlert, Input } from '@/components/ui';
import { AuthLayout } from './AuthLayout';

export function ForgotPasswordPage() {
  const forgot = useForgotPassword();
  const [sent, setSent] = useState(false);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ForgotPasswordInput>({ resolver: zodResolver(ForgotPasswordInput), defaultValues: { email: '' } });

  const onSubmit = handleSubmit(async (values) => {
    try {
      await forgot.mutateAsync(values);
      setSent(true);
    } catch {
      /* forgot.error (429 гэх мэт)-оор харуулна */
    }
  });

  return (
    <AuthLayout
      title="Нууц үг сэргээх"
      subtitle="Бүртгэлтэй имэйл хаягаа оруулна уу"
      footer={
        <Link to="/login" className="font-medium text-blue-700 hover:underline">
          Нэвтрэх хуудас руу буцах
        </Link>
      }
    >
      {sent ? (
        <InfoAlert>
          Хэрэв энэ имэйлээр бүртгэл байгаа бол нууц үг сэргээх холбоос илгээлээ. Холбоос {PASSWORD_RESET_TTL_MINUTES} минутын турш хүчинтэй. Имэйл ирэхгүй бол
          спам (хогийн) хавтсаа шалгана уу.
        </InfoAlert>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          <Field label="Имэйл" htmlFor="email" error={errors.email?.message}>
            <Input id="email" type="email" autoComplete="email" autoFocus invalid={!!errors.email} {...register('email')} />
          </Field>
          <ErrorAlert error={forgot.error} />
          <Button type="submit" variant="primary" className="w-full" loading={forgot.isPending}>
            Сэргээх холбоос илгээх
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
