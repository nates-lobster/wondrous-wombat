import React, { useEffect, useState } from 'react';
import { api } from '../core/storage';
import { useOsmosis } from '../context/OsmosisContext';
import { Modal } from './ui/Modal';
import { OsmosisLogo } from './ui/OsmosisLogo';

export function AuthModal() {
  const { authModalOpen, authModalMode, closeAuthModal, loginWithEmail, registerWithEmail, smtpConfigured } = useOsmosis();

  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>(authModalMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (authModalOpen) {
      setMode(authModalMode);
      setError('');
      setInfo('');
      setPassword('');
    }
  }, [authModalOpen, authModalMode]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setBusy(true);
    try {
      if (mode === 'forgot') {
        const res = await api.requestReset(email.trim());
        setInfo(res.message || 'If that account exists, a reset link has been sent.');
      } else if (mode === 'register') {
        await registerWithEmail(email.trim(), password, displayName.trim());
      } else {
        await loginWithEmail(email.trim(), password);
      }
    } catch (err) {
      setError((err as Error).message || 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={authModalOpen}
      onClose={closeAuthModal}
      title={
        mode === 'forgot'
          ? 'Reset password'
          : mode === 'register'
          ? 'Create an Osmosis account'
          : 'Sign in to Osmosis'
      }
      description="Use any email address to sync workspaces and publish revocable share links."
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

        <div className="tactile-track grid grid-cols-2 gap-1 p-1 text-xs font-medium">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError('');
            }}
            className={`px-2 py-1.5 leading-tight transition-colors ${
              mode === 'login' ? 'tactile-thumb' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            Sign in
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError('');
            }}
            className={`px-2 py-1.5 leading-tight transition-colors ${
              mode === 'register' ? 'tactile-thumb' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            Create account
          </button>
        </div>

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

        {mode === 'forgot' && !smtpConfigured && (
          <div className="rounded-lg border border-[var(--glass-line)] bg-[var(--bg-canvas)]/50 px-3 py-2 text-xs text-[var(--text-muted)]">
            Note: Outbound email (SMTP) is not configured on this server yet, so reset links cannot be delivered right now.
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

        <button type="submit" disabled={busy} className="btn-primary w-full px-4 py-2.5 text-sm">
          {busy
            ? 'Please wait...'
            : mode === 'forgot'
            ? 'Send reset link'
            : mode === 'register'
            ? 'Create account'
            : 'Sign in'}
        </button>

        <p className="text-center text-xs text-[var(--text-muted)]">
          Prefer offline? Close this dialog to continue in local guest mode.
        </p>
      </form>
    </Modal>
  );
}
