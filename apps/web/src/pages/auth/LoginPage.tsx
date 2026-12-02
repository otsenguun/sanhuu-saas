import { lazy, Suspense, useCallback, useReducer, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { LoginInput } from '@sanhuu/shared';
import { useSession } from '@/auth/session-context';
import { Button, ErrorAlert, Field, Input } from '@/components/ui';
import { initialLoginStep, isPlausibleMfaCode, loginStepReducer } from '@/lib/login-mfa';
import { AuthLayout } from './AuthLayout';

/** Mock горимын тусламж — production build-д (VITE_API_MOCK!=true) огт орохгүй */
const MockLoginHint = import.meta.env.VITE_API_MOCK === 'true' ? lazy(() => import('@/api/mock/MockLoginHint')) : null;

function MfaStep({
  useRecovery,
  onToggle,
  onBack,
  onSubmit,
}: {
  useRecovery: boolean;
  onToggle: () => void;
  onBack: () => void;
  onSubmit: (code: string) => Promise<void>;
}) {
  const [code, setCode] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);
  const valid = isPlausibleMfaCode(code);

  return (
    <AuthLayout
      title="Хоёр шатлалт баталгаажуулалт"
      subtitle={
        useRecovery
          ? 'Сэргээх кодуудаас нэгийг оруулна уу (нэг удаагийн)'
          : 'Баталгаажуулагч аппын 6 оронтой кодыг оруулна уу'
      }
      footer={
        <button type="button" onClick={onBack} className="font-medium text-blue-700 hover:underline">
          Буцах
        </button>
      }
    >
      <form
        noValidate
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!valid) return;
          setError(null);
          setLoading(true);
          try {
            await onSubmit(code.trim());
          } catch (err) {
            setError(err);
            setLoading(false);
          }
        }}
      >
        <Field
          label={useRecovery ? 'Сэргээх код' : 'Баталгаажуулах код'}
          htmlFor="mfa-code"
          hint={useRecovery ? 'Жишээ: abcde-12345' : '6 оронтой тоо'}
        >
          <Input
            id="mfa-code"
            autoFocus
            autoComplete="one-time-code"
            inputMode={useRecovery ? 'text' : 'numeric'}
            maxLength={20}
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        </Field>
        <ErrorAlert error={error} />
        <Button type="submit" variant="primary" className="w-full" loading={loading} disabled={!valid}>
          Баталгаажуулах
        </Button>
        <button type="button" onClick={onToggle} className="w-full text-center text-sm text-blue-700 hover:underline">
          {useRecovery ? 'Баталгаажуулагч аппын код ашиглах' : 'Сэргээх код ашиглах'}
        </button>
      </form>
    </AuthLayout>
  );
}

export function LoginPage() {
  const { login, loginMfa } = useSession();
  const location = useLocation();
  const [error, setError] = useState<unknown>(null);
  const [step, dispatch] = useReducer(loginStepReducer, initialLoginStep);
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
      const challenge = await login(values);
      if (challenge) dispatch({ type: 'challenge', mfaToken: challenge.mfaToken });
      // Бүрэн нэвтэрсэн бол чиглүүлэлтийг PublicOnly хийнэ (location.state.from руу)
    } catch (e) {
      setError(e);
    }
  });

  if (step.step === 'mfa') {
    return (
      <MfaStep
        key={step.useRecovery ? 'recovery' : 'totp'}
        useRecovery={step.useRecovery}
        onToggle={() => dispatch({ type: 'toggleRecovery' })}
        onBack={() => dispatch({ type: 'back' })}
        onSubmit={(code) => loginMfa({ mfaToken: step.mfaToken, code })}
      />
    );
  }

  return (
    <AuthLayout
      title="Нэвтрэх"
      subtitle="Бүртгэлтэй имэйл хаяг, нууц үгээ оруулна уу"
      footer={
        <>
          Бүртгэлгүй юу?{' '}
          <Link to="/register" state={location.state} className="font-medium text-blue-700 hover:underline">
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
        <div className="text-right">
          <Link to="/forgot-password" className="text-sm text-blue-700 hover:underline">
            Нууц үгээ мартсан уу?
          </Link>
        </div>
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
