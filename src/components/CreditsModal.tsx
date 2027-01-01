import React, { useEffect, useState } from 'react';
import { CheckCircle2, Coins } from 'lucide-react';
import type { CreditPack } from '../core/types';
import { api } from '../core/storage';
import { OPEN_BILLING_EVENT } from '../core/version';
import { useOsmosis } from '../context/OsmosisContext';
import { Modal } from './ui/Modal';
import { useToast } from './ui/ToastProvider';

export function CreditsModal() {
  const { user, openAuthModal, smtpConfigured, refreshAccount } = useOsmosis();
  const { pushToast } = useToast();

  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [packs, setPacks] = useState<CreditPack[]>([]);
  const [balanceCredits, setBalanceCredits] = useState(0);
  const [signupBonus, setSignupBonus] = useState(50);
  const [eduBonus, setEduBonus] = useState(50);
  const [eduEmailVerifiedAt, setEduEmailVerifiedAt] = useState<string | null>(null);
  const [eduInput, setEduInput] = useState('');
  const [eduBusy, setEduBusy] = useState(false);
  const [eduCodeSentTo, setEduCodeSentTo] = useState<string | null>(null);
  const [eduCodeInput, setEduCodeInput] = useState('');
  const [eduVerifyBusy, setEduVerifyBusy] = useState(false);
  const [stripeConfigured, setStripeConfigured] = useState(false);
  const [billingSmtp, setBillingSmtp] = useState(smtpConfigured);
  const [checkoutBusy, setCheckoutBusy] = useState<string | null>(null);

  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener(OPEN_BILLING_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_BILLING_EVENT, onOpen);
  }, []);

  useEffect(() => {
    if (!open || !user) return;
    let cancelled = false;
    setLoading(true);
    api
      .getBillingPacks()
      .then((res) => {
        if (cancelled) return;
        setPacks(res.packs || []);
        setBalanceCredits(res.balanceCredits || 0);
        setSignupBonus(res.signupBonusCredits ?? 50);
        setEduBonus(res.eduBonusCredits ?? 50);
        setEduEmailVerifiedAt(res.eduEmailVerifiedAt ?? user.eduEmailVerifiedAt ?? null);
        setEduInput((prev) => prev || res.eduEmail || user.eduEmail || (user.email.includes('.edu') ? user.email : ''));
        setStripeConfigured(Boolean(res.stripeConfigured));
        if (typeof res.smtpConfigured === 'boolean') setBillingSmtp(res.smtpConfigured);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, user]);

  return (
    <Modal
      open={open}
      onClose={() => setOpen(false)}
      title="AI credits"
      description="Core study is free forever. 1 credit = $0.01 USD."
      size="md"
    >
      {!user ? (
        <div className="space-y-4">
          <p className="text-sm text-[var(--text-secondary)]">
            Create a free account to unlock {signupBonus} trial credits (+{eduBonus} with a verified .edu email).
          </p>
          <div className="flex items-center justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className="btn-glass px-3.5 py-2 text-xs font-medium">
              Continue free
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                openAuthModal('register');
              }}
              className="btn-primary px-4 py-2 text-xs font-medium"
            >
              Sign in / Create account
            </button>
          </div>
        </div>
      ) : loading ? (
        <div className="py-6 text-center text-xs text-[var(--text-muted)]">Loading credits...</div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center justify-between border border-[var(--border-base)] bg-[var(--bg-canvas)]/50 px-4 py-3">
            <div className="inline-flex items-center gap-2 text-sm font-medium text-[var(--text-primary)]">
              <Coins className="h-4 w-4 text-[var(--accent-text)]" />
              Balance
            </div>
            <span className="font-mono text-xl font-semibold tabular-nums text-[var(--text-primary)]">
              {balanceCredits.toFixed(2)} <span className="text-xs font-normal text-[var(--text-muted)]">cr</span>
            </span>
          </div>

          {eduEmailVerifiedAt ? (
            <div className="inline-flex items-center gap-1.5 text-xs text-[var(--state-mastered)]">
              <CheckCircle2 className="h-3.5 w-3.5" />
              +{eduBonus} cr academic bonus applied
            </div>
          ) : (
            <div className="space-y-2.5">
              <form
                className="flex flex-wrap items-center gap-2"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const trimmed = eduInput.trim();
                  if (!trimmed) return;
                  setEduBusy(true);
                  try {
                    const res = await api.requestEduVerification(trimmed);
                    setEduCodeSentTo(res.eduEmail || trimmed);
                    setEduCodeInput('');
                    pushToast(`6-digit code sent to ${res.eduEmail || trimmed}.`, 'success');
                  } catch (err) {
                    pushToast((err as Error).message || 'Could not send email.', 'error');
                  } finally {
                    setEduBusy(false);
                  }
                }}
              >
                <input
                  type="email"
                  value={eduInput}
                  onChange={(e) => setEduInput(e.target.value)}
                  placeholder="you@university.edu (+50 cr)"
                  disabled={!billingSmtp || eduBusy}
                  className="glass-input min-w-[180px] flex-1 px-3 py-1.5 text-xs"
                />
                <button
                  type="submit"
                  disabled={!billingSmtp || eduBusy || !eduInput.trim()}
                  className="btn-glass px-3 py-1.5 text-xs font-medium disabled:opacity-50"
                >
                  {eduBusy ? 'Sending...' : eduCodeSentTo ? 'Resend code' : `Send code (+${eduBonus} cr)`}
                </button>
              </form>

              {eduCodeSentTo && (
                <form
                  className="flex flex-wrap items-center gap-2 border border-[var(--border-base)] bg-[var(--bg-canvas)]/45 p-2.5"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const cleanCode = eduCodeInput.replace(/\s+/g, '');
                    if (!/^\d{6}$/.test(cleanCode)) {
                      pushToast('Enter the 6-digit verification code from your .edu inbox.', 'warning');
                      return;
                    }
                    setEduVerifyBusy(true);
                    try {
                      const res = await api.verifyEduCode(cleanCode, eduCodeSentTo);
                      setEduEmailVerifiedAt(new Date().toISOString());
                      setEduCodeSentTo(null);
                      setEduCodeInput('');
                      if (res.eduBonusGranted) {
                        setBalanceCredits((prev) => prev + (res.creditsGranted || eduBonus));
                      }
                      await refreshAccount();
                      pushToast(
                        res.eduBonusGranted
                          ? `.edu verified! +${res.creditsGranted || eduBonus} credits unlocked.`
                          : '.edu email verified.',
                        'success'
                      );
                    } catch (err) {
                      pushToast((err as Error).message || 'Invalid verification code.', 'error');
                    } finally {
                      setEduVerifyBusy(false);
                    }
                  }}
                >
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={eduCodeInput}
                    onChange={(e) => setEduCodeInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="6-digit code"
                    disabled={eduVerifyBusy}
                    className="glass-input w-36 px-3 py-1.5 font-mono text-xs tracking-widest"
                  />
                  <button
                    type="submit"
                    disabled={eduVerifyBusy || eduCodeInput.length !== 6}
                    className="btn-primary px-3 py-1.5 text-xs font-medium disabled:opacity-50"
                  >
                    {eduVerifyBusy ? 'Verifying...' : 'Confirm code'}
                  </button>
                  <span className="text-[11px] text-[var(--text-muted)]">Sent to {eduCodeSentTo}</span>
                </form>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {packs.map((pack) => (
              <div
                key={pack.id}
                className="flex flex-col justify-between border border-[var(--border-base)] bg-[var(--bg-canvas)]/45 p-3.5"
              >
                <div>
                  <div className="text-xs font-semibold text-[var(--text-primary)]">{pack.label}</div>
                  <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[var(--text-primary)]">
                    ${pack.priceUsd}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
                    {pack.credits.toLocaleString()} cr
                  </div>
                </div>
                <button
                  type="button"
                  disabled={!stripeConfigured || !pack.stripePriceConfigured || checkoutBusy === pack.id}
                  onClick={async () => {
                    setCheckoutBusy(pack.id);
                    try {
                      const { url } = await api.createCheckout(pack.id);
                      if (url) window.location.assign(url);
                    } catch (err) {
                      pushToast((err as Error).message || 'Checkout unavailable.', 'error');
                    } finally {
                      setCheckoutBusy(null);
                    }
                  }}
                  className="btn-glass mt-3 w-full py-1.5 text-xs font-medium disabled:opacity-50"
                >
                  {checkoutBusy === pack.id ? 'Opening...' : !stripeConfigured ? 'Unavailable' : 'Buy'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </Modal>
  );
}
