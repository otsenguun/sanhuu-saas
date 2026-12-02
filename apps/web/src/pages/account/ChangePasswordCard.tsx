import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useChangePassword } from '@/api/hooks';
import { Button, Card, ErrorAlert, Field, Input } from '@/components/ui';
import { useToast } from '@/components/toast-context';
import { ChangePasswordForm } from '@/lib/password';

export function ChangePasswordCard() {
  const change = useChangePassword();
  const toast = useToast();
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<ChangePasswordForm>({
    resolver: zodResolver(ChangePasswordForm),
    defaultValues: { currentPassword: '', newPassword: '', confirmPassword: '' },
  });

  const onSubmit = handleSubmit(async ({ currentPassword, newPassword }) => {
    try {
      await change.mutateAsync({ currentPassword, newPassword });
      toast.success('Нууц үг солигдлоо. Бусад төхөөрөмжөөс гарлаа.');
      reset();
    } catch {
      /* change.error */
    }
  });

  return (
    <Card className="mt-6 p-5">
      <h2 className="font-medium text-slate-900">Нууц үг солих</h2>
      <p className="mt-1 text-sm text-slate-500">Нууц үг солигдоход бусад бүх төхөөрөмж дээрх нэвтрэлт хүчингүй болно.</p>
      <form onSubmit={onSubmit} className="mt-4 max-w-sm space-y-4" noValidate>
        <Field label="Одоогийн нууц үг" htmlFor="cp-current" error={errors.currentPassword?.message}>
          <Input id="cp-current" type="password" autoComplete="current-password" invalid={!!errors.currentPassword} {...register('currentPassword')} />
        </Field>
        <Field label="Шинэ нууц үг" htmlFor="cp-new" error={errors.newPassword?.message} hint="Хамгийн багадаа 8 тэмдэгт">
          <Input id="cp-new" type="password" autoComplete="new-password" invalid={!!errors.newPassword} {...register('newPassword')} />
        </Field>
        <Field label="Шинэ нууц үг давтах" htmlFor="cp-confirm" error={errors.confirmPassword?.message}>
          <Input id="cp-confirm" type="password" autoComplete="new-password" invalid={!!errors.confirmPassword} {...register('confirmPassword')} />
        </Field>
        <ErrorAlert error={change.error} />
        <Button type="submit" variant="primary" loading={change.isPending}>
          Нууц үг солих
        </Button>
      </form>
    </Card>
  );
}
