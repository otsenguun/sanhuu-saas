/** Нэвтрэх хуудасны 2 алхамт төлөв (нууц үг -> 2FA код). */
export type LoginStep = { step: 'password' } | { step: 'mfa'; mfaToken: string; useRecovery: boolean };

export const initialLoginStep: LoginStep = { step: 'password' };

export type LoginStepAction = { type: 'challenge'; mfaToken: string } | { type: 'toggleRecovery' } | { type: 'back' };

export function loginStepReducer(state: LoginStep, action: LoginStepAction): LoginStep {
  switch (action.type) {
    case 'challenge':
      return { step: 'mfa', mfaToken: action.mfaToken, useRecovery: false };
    case 'toggleRecovery':
      return state.step === 'mfa' ? { ...state, useRecovery: !state.useRecovery } : state;
    case 'back':
      return initialLoginStep;
  }
}

/** Код: 6 оронтой TOTP эсвэл сэргээх код (contracts MfaCode: 6..20 тэмдэгт) */
export const isPlausibleMfaCode = (raw: string): boolean => {
  const c = raw.trim();
  return c.length >= 6 && c.length <= 20;
};
