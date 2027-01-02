import React, { useEffect, useState } from 'react';
import { api } from '../core/storage';
import { useOsmosis } from '../context/OsmosisContext';
import { Modal } from './ui/Modal';
import { OsmosisLogo } from './ui/OsmosisLogo';
import { LiquidSegmented } from './ui/LiquidControls';
import { useToast } from './ui/ToastProvider';

const EDU_REGEX = /@[^@\s]+\.(edu(\.[a-z]{2,})?|ac\.[a-z]{2,})$/i;
function isLikelyStudentEmail(addr: string): boolean {
  return EDU_REGEX.test(addr.trim());
}

export function AuthModal() {
  const {
    authModalOpen,
    authModalMode,
    closeAuthModal,
    loginWithEmail,
    registerWithEmail,
    refreshAccount,
    smtpConfigured,
  } = useOsmosis();
  const { pushToast } = useToast();

  const [mode, setMode] = useState<'login' | 'register' | 'forgot' | 'verify_code' | 'verify_edu'>(authModalMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [verificationCode, setVerificationCode] = useState('');
  const [devCodeHint, setDevCodeHint] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (authModalOpen) {
      setMode(authModalMode);
      setError('');
      setInfo('');
      setPassword('');
      setVerificationCode('');
      setDevCodeHint(null);
    }
  }, [authModalOpen, authModalMode]);

  const isVerifyMode = mode === 'verify_code' || mode === 'verify_edu';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setBusy(true);
    try {
      if (isVerifyMode) {
        const clean = verificationCode.replace(/\s+/g, '');
        if (!/^\d{6}$/.test(clean)) {
          setError('Enter the 6-digit verification code sent to your email.');
          return;
        }
        const res = await api.verifyCode(clean, email.trim());
        await refreshAccount();
        pushToast(
          res.eduBonusGranted
            ? `.edu email verified! +${res.creditsGranted || 50} bonus credits unlocked.`
            : 'Email verified successfully.',
          'success'
        );
        closeAuthModal();
      } else if (mode === 'forgot') {
        const res = await api.requestReset(email.trim());
        setInfo(res.message || 'If that account exists, a reset link has been sent.');
      } else if (mode === 'register') {
        const res = await registerWithEmail(email.trim(), password, displayName.trim());
        const isEdu = isLikelyStudentEmail(email.trim()) || Boolean(res.eduVerificationRequired);
        setMode(isEdu ? 'verify_edu' : 'verify_code');
        setVerificationCode('');
        setDevCodeHint(res.devCode || null);

        if (res.verificationCodeSent || res.eduCodeSent) {
          setInfo(
            isEdu
              ? `Account created! Enter the 6-digit code sent to ${email.trim()} to verify your .edu email and unlock +50 bonus credits.`
              : `Account created! Enter the 6-digit verification code sent to ${email.trim()} to verify your account.`
          );
        } else if (res.devCode) {
          setInfo(
            `Account created! (Testing mode: your 6-digit verification code is ${res.devCode})`
          );
        } else {
          setInfo(
            `Account created! Enter the 6-digit verification code sent to ${email.trim()}.`
          );
        }
      } else {
        await loginWithEmail(email.trim(), password);
      }
    } catch (err) {
      setError((err as Error).message || 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleResendCode = async () => {
    setError('');
    setInfo('');
    setBusy(true);
    try {
      if (mode === 'verify_edu' || isLikelyStudentEmail(email.trim())) {
        const res = await api.requestEduVerification(email.trim());
        setInfo(`A new 6-digit code was sent to ${res.eduEmail || email.trim()}.`);
      } else {
        const res = await api.requestVerification(email.trim());
        if (res.devCode) {
          setDevCodeHint(res.devCode);
          setInfo(`Outbound email is not configured. For testing, your verification code is ${res.devCode}.`);
        } else {
          setInfo(`A new 6-digit verification code was sent to ${res.email || email.trim()}.`);
        }
      }
    } catch (err) {
      setError((err as Error).message || 'Could not send verification code.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={authModalOpen}
      onClose={closeAuthModal}
      title={
        mode === 'verify_edu'
          ? 'Verify your .edu email'
          : mode === 'verify_code'
          ? 'Verify your email'
          : mode === 'forgot'
          ? 'Reset password'
          : mode === 'register'
          ? 'Create an Osmosis account'
          : 'Sign in to Osmosis'
      }
      description={
        mode === 'verify_edu'
          ? `Enter the 6-digit code sent to ${email || 'your student email'} to unlock +50 bonus AI credits.`
          : mode === 'verify_code'
          ? `Enter the 6-digit verification code sent to ${email || 'your email'} to verify your account.`
          : 'Use any email address to sync workspaces and publish revocable share links.'
      }
      size="sm"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="tactile-surface flex items-center gap-3 p-3">
          <OsmosisLogo size={40} />
          <div className="min-w-0">
            <div className="font-display text-sm font-semibold text-[var(--text-primary)]">
              Osmosis Study Studio
            </div>
            <div className="text-xs text-[var(--text-secondary)]">
              Spaced repetition, active recall, and synced snapshots.
            </div>
          </div>
        </div>

        {!isVerifyMode && (
          <LiquidSegmented<'login' | 'register'>
            ariaLabel="Account mode"
            fullWidth
            size="md"
            value={mode === 'register' ? 'register' : 'login'}
            onChange={(next) => {
              setMode(next);
              setError('');
            }}
            options={[
              { value: 'login', label: 'Sign in' },
              { value: 'register', label: 'Create account' },
            ]}
          />
        )}

        {isVerifyMode ? (
          <div className="space-y-3">
            <label className="block text-sm font-medium text-[var(--text-secondary)]">
              6-digit verification code
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                data-autofocus
                maxLength={6}
                value={verificationCode}
                onChange={(e) => setVerificationCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="123456"
                className="glass-input mt-1 w-full px-3 py-2.5 text-center font-mono text-lg tracking-[0.35em]"
              />
            </label>
            <div className="flex items-center justify-between gap-2 text-xs">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleResendCode()}
                className="text-[var(--accent-text)] hover:underline disabled:opacity-50"
              >
                Send / resend code
              </button>
              <button
                type="button"
                onClick={closeAuthModal}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                Verify later
              </button>
            </div>
          </div>
        ) : (
          <>
            {mode === 'register' && (
              <label className="block text-sm font-medium text-[var(--text-secondary)]">
                Display name (optional)
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="e.g. Alex"
                  maxLength={60}
                  className="glass-input mt-1 w-full px-3 py-2 text-base sm:text-sm"
                />
              </label>
            )}

            <label className="block text-sm font-medium text-[var(--text-secondary)]">
              Email address
              <input
                type="email"
                required
                data-autofocus
                autoComplete="email"
                inputMode="email"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="glass-input mt-1 w-full px-3 py-2 text-base sm:text-sm"
              />
            </label>

            {mode !== 'forgot' && (
              <label className="block text-sm font-medium text-[var(--text-secondary)]">
                Password
                <input
                  type="password"
                  required
                  minLength={mode === 'register' ? 8 : 1}
                  autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'register' ? 'At least 8 characters' : 'Your password'}
                  className="glass-input mt-1 w-full px-3 py-2 text-base sm:text-sm"
                />
              </label>
            )}

            {mode === 'login' && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setMode('forgot');
                    setError('');
                    setInfo('');
                  }}
                  className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  Forgot password?
                </button>
              </div>
            )}
          </>
        )}

        {isVerifyMode && devCodeHint && !smtpConfigured && (
          <div className="rounded-lg border border-[var(--glass-line)] bg-[var(--bg-canvas)]/50 px-3 py-2 text-xs text-[var(--text-secondary)]">
            Testing note: Outbound email delivery is not configured on this server yet. Use code <span className="font-mono font-semibold text-[var(--accent-text)]">{devCodeHint}</span> to verify.
          </div>
        )}

        {(mode === 'forgot' || isVerifyMode) && !smtpConfigured && !devCodeHint && (
          <div className="rounded-lg border border-[var(--glass-line)] bg-[var(--bg-canvas)]/50 px-3 py-2 text-xs text-[var(--text-muted)]">
            Note: Outbound email delivery is not configured on this server yet, so emails cannot be delivered right now.
          </div>
        )}

        {info && (
          <div className="rounded-lg border border-[var(--state-mastered)]/35 bg-[var(--state-mastered-soft)] px-3 py-2 text-xs text-[var(--state-mastered)]">
            {info}
          </div>
        )}

        {error && (
          <div className="rounded-lg border border-[var(--state-due)]/30 bg-[var(--state-due-soft)] px-3 py-2 text-xs text-[var(--state-due)]">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={busy || (isVerifyMode && verificationCode.length !== 6)}
          className="btn-primary w-full px-4 py-2.5 text-sm disabled:opacity-50"
        >
          {busy
            ? 'Please wait...'
            : isVerifyMode
            ? 'Verify 6-digit code'
            : mode === 'forgot'
            ? 'Send reset link'
            : mode === 'register'
            ? 'Create account'
            : 'Sign in'}
        </button>

        {!isVerifyMode && (
          <p className="text-center text-xs text-[var(--text-muted)]">
            Prefer offline? Close this dialog to continue in local guest mode.
          </p>
        )}
      </form>
    </Modal>
  );
}
