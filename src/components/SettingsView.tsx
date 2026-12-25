import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Coins,
  Compass,
  Copy,
  Download,
  Link2,
  Monitor,
  Moon,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  CreditLedgerEntry,
  CreditPack,
  RunCountOption,
  StrictnessPresetId,
  ThemeMode,
  Workspace,
} from '../core/types';
import { RUN_COUNT_OPTIONS, STRICTNESS_PRESETS, resolveEffectiveConfig } from '../core/engine';
import { ACCENT_PRESETS } from '../core/contrast';
import { FLASHCARD_AUTHORING_SCHEMA, QUESTION_AUTHORING_SCHEMA } from '../core/seed';
import { APP_RELEASE_CHANNEL, APP_RELEASE_LABEL, requestWelcomeTour } from '../core/version';
import { api } from '../core/storage';
import { useOsmosis } from '../context/OsmosisContext';
import { useToast } from './ui/ToastProvider';
import { ConfirmDialog } from './ui/ConfirmDialog';

export function SettingsView() {
  const {
    themeMode,
    setThemeMode,
    accentColor,
    setAccentColor,
    guardedAccent,
    activeWorkspace,
    updateWorkspaceSettings,
    mutateActiveWorkspace,
    user,
    openAuthModal,
    logoutAccount,
    updateAccountProfile,
    shares,
    revokeShareLink,
    openShareModal,
    smtpConfigured,
  } = useOsmosis();
  const { pushToast } = useToast();

  const [billingLoading, setBillingLoading] = useState(false);
  const [creditPacks, setCreditPacks] = useState<CreditPack[]>([]);
  const [balanceCredits, setBalanceCredits] = useState(0);
  const [trialEligible, setTrialEligible] = useState(false);
  const [trialReason, setTrialReason] = useState<string | null>(null);
  const [trialPageCap, setTrialPageCap] = useState(30);
  const [stripeConfigured, setStripeConfigured] = useState(false);
  const [ledger, setLedger] = useState<CreditLedgerEntry[]>([]);
  const [checkoutBusy, setCheckoutBusy] = useState<string | null>(null);
  const [verifyBusy, setVerifyBusy] = useState(false);

  useEffect(() => {
    if (!user) {
      setCreditPacks([]);
      setLedger([]);
      return;
    }
    let cancelled = false;
    setBillingLoading(true);
    Promise.all([api.getBillingPacks(), api.getBillingLedger()])
      .then(([p, l]) => {
        if (cancelled) return;
        setCreditPacks(p.packs || []);
        setBalanceCredits(p.balanceCredits || 0);
        setTrialEligible(Boolean(p.trialEligible));
        setTrialReason(p.trialReason || null);
        setTrialPageCap(p.trialPageCap || 30);
        setStripeConfigured(Boolean(p.stripeConfigured));
        setLedger(l.entries || []);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setBillingLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwBusy, setPwBusy] = useState(false);

  const [revokeTarget, setRevokeTarget] = useState<string | null>(null);
  const [pendingBackup, setPendingBackup] = useState<Workspace | null>(null);

  const settings = activeWorkspace.settings;
  const effectiveConfig = resolveEffectiveConfig(settings);

  const downloadJson = (data: unknown, filename: string) => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportBackup = () => {
    const slug = activeWorkspace.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    downloadJson({ schemaVersion: 2, workspace: activeWorkspace }, `osmosis-backup-${slug}.json`);
    pushToast('Workspace backup exported', 'success');
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as { workspace?: Workspace };
      const ws = parsed.workspace || (parsed as unknown as Workspace);
      if (!ws || !Array.isArray(ws.questions) || !Array.isArray(ws.cards)) {
        pushToast('Backup file does not match Osmosis workspace format.', 'error');
        return;
      }
      setPendingBackup(ws);
    } catch {
      pushToast('Could not read JSON backup file.', 'error');
    }
  };

  const copyAuthoringBrief = async (kind: 'questions' | 'cards') => {
    const schema = kind === 'questions' ? QUESTION_AUTHORING_SCHEMA : FLASHCARD_AUTHORING_SCHEMA;
    await navigator.clipboard.writeText(JSON.stringify(schema, null, 2)).catch(() => {});
    pushToast(`Copied ${kind} JSON schema`, 'success');
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await updateAccountProfile({ displayName: displayName.trim() });
      pushToast('Profile updated', 'success');
    } catch (err) {
      pushToast((err as Error).message || 'Could not update profile.', 'error');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwBusy(true);
    try {
      await api.changePassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      pushToast('Password updated', 'success');
    } catch (err) {
      pushToast((err as Error).message || 'Could not update password.', 'error');
    } finally {
      setPwBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 sm:p-6">
      {/* Appearance & WCAG-guarded custom accent */}
      <section className="glass-panel rounded-2xl p-5 sm:p-6 space-y-5">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-[var(--text-primary)]">Appearance</h2>
          <p className="text-xs text-[var(--text-muted)]">
            Dark glass is default. Switch to light or system mode anytime; custom accents are contrast-checked automatically.
          </p>
        </div>

        <div className="grid grid-cols-3 gap-2 max-w-sm">
          {([
            { id: 'dark', label: 'Dark', Icon: Moon },
            { id: 'light', label: 'Light', Icon: Sun },
            { id: 'system', label: 'System', Icon: Monitor },
          ] as Array<{ id: ThemeMode; label: string; Icon: React.ComponentType<{ className?: string }> }>).map(
            ({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                aria-pressed={themeMode === id}
                onClick={() => setThemeMode(id)}
                className={`flex items-center justify-center gap-1.5 rounded-lg border py-2 text-sm font-medium transition-colors ${
                  themeMode === id
                    ? 'nav-item-active'
                    : 'border-[var(--glass-line)] bg-[var(--bg-elevated)]/60 text-[var(--text-secondary)] hover:border-[var(--glass-line-hover)]'
                }`}
              >
                <Icon className="h-4 w-4" />
                {label}
              </button>
            )
          )}
        </div>

        <div className="space-y-2.5 border-t border-[var(--border-hairline)] pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-medium text-[var(--text-secondary)]">Hero &amp; stripe accent</span>
            <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
              Text contrast {guardedAccent.ratioOnSurface}:1 · Button {guardedAccent.buttonTextRatio}:1
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {ACCENT_PRESETS.map((p) => {
              const active = accentColor.toLowerCase() === p.hex.toLowerCase();
              return (
                <button
                  key={p.hex}
                  type="button"
                  onClick={() => setAccentColor(p.hex)}
                  aria-pressed={active}
                  className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? 'nav-item-active'
                      : 'border-[var(--glass-line)] bg-[var(--bg-elevated)]/60 text-[var(--text-secondary)] hover:border-[var(--glass-line-hover)]'
                  }`}
                >
                  <span className="h-3 w-3 rounded-full border border-white/20" style={{ backgroundColor: p.hex }} />
                  {p.label}
                </button>
              );
            })}
            <label className="btn-glass inline-flex cursor-pointer items-center gap-2 px-2.5 py-1 text-xs text-[var(--text-secondary)]">
              Custom
              <input
                type="color"
                value={accentColor}
                onChange={(e) => setAccentColor(e.target.value)}
                aria-label="Custom accent color"
                className="h-5 w-7 cursor-pointer border-0 bg-transparent p-0"
              />
            </label>
          </div>
          {guardedAccent.adjusted && (
            <p className="text-xs text-[var(--state-learning)]">
              Automatically adjusted tone for legible contrast against this surface.
            </p>
          )}
        </div>
      </section>

      {/* Learning engine & strictness */}
      <section className="glass-panel rounded-2xl p-5 sm:p-6 space-y-5">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-[var(--text-primary)]">Learning engine &amp; defaults</h2>
          <p className="text-xs text-[var(--text-muted)]">
            Configure spaced repetition strictness, run size, and active study behavior for {activeWorkspace.name}.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          {Object.values(STRICTNESS_PRESETS).map((preset) => (
            <button
              key={preset.id}
              type="button"
              aria-pressed={settings.strictnessPreset === preset.id}
              onClick={() =>
                updateWorkspaceSettings({
                  strictnessPreset: preset.id as StrictnessPresetId,
                  targetRetentionOverride: null,
                  passesToMasterOverride: null,
                  leechThresholdOverride: null,
                })
              }
              className={`rounded-xl border p-3.5 text-left transition-colors ${
                settings.strictnessPreset === preset.id
                  ? 'border-[var(--stripe-accent)]/55 bg-[var(--accent-soft)]'
                  : 'border-[var(--glass-line)] bg-[var(--bg-elevated)]/60 hover:border-[var(--glass-line-hover)]'
              }`}
            >
              <div className="text-sm font-semibold text-[var(--text-primary)]">{preset.label}</div>
              <p className="mt-1 text-xs text-[var(--text-muted)]">{preset.description}</p>
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="block text-sm font-medium text-[var(--text-secondary)]">
            Default run length
            <select
              value={String(settings.defaultCount)}
              onChange={(e) => {
                const v = e.target.value;
                updateWorkspaceSettings({ defaultCount: v === 'all' ? 'all' : (Number(v) as RunCountOption) });
              }}
              className="glass-input mt-1.5 w-full px-3 py-2 text-sm"
            >
              {RUN_COUNT_OPTIONS.map((opt) => (
                <option key={String(opt.value)} value={String(opt.value)}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-sm font-medium text-[var(--text-secondary)]">
            Idle auto-pause (seconds)
            <input
              type="number"
              min={30}
              max={600}
              step={10}
              value={settings.idleTimeoutSec}
              onChange={(e) =>
                updateWorkspaceSettings({
                  idleTimeoutSec: Math.max(30, Math.min(600, Number(e.target.value) || 90)),
                })
              }
              className="glass-input mt-1.5 w-full px-3 py-2 font-mono text-sm tabular-nums"
            />
          </label>

          <label className="block text-sm font-medium text-[var(--text-secondary)]">
            Target retention ({Math.round(effectiveConfig.targetRetention * 100)}%)
            <input
              type="range"
              min={70}
              max={98}
              value={Math.round(effectiveConfig.targetRetention * 100)}
              onChange={(e) =>
                updateWorkspaceSettings({ targetRetentionOverride: Number(e.target.value) / 100 })
              }
              className="mt-2 block w-full accent-[var(--stripe-accent)]"
            />
          </label>

          <label className="block text-sm font-medium text-[var(--text-secondary)]">
            Known-question mix ({settings.knownMixPct}%)
            <input
              type="range"
              min={0}
              max={50}
              step={5}
              value={settings.knownMixPct}
              onChange={(e) => updateWorkspaceSettings({ knownMixPct: Number(e.target.value) })}
              className="mt-2 block w-full accent-[var(--stripe-accent)]"
            />
          </label>

          <label className="block text-sm font-medium text-[var(--text-secondary)]">
            Passes required to master
            <input
              type="number"
              min={1}
              max={5}
              value={effectiveConfig.passesToMaster}
              onChange={(e) =>
                updateWorkspaceSettings({
                  passesToMasterOverride: Math.max(1, Math.min(5, Number(e.target.value) || 2)),
                })
              }
              className="glass-input mt-1.5 w-full px-3 py-2 font-mono text-sm tabular-nums"
            />
          </label>

          <label className="block text-sm font-medium text-[var(--text-secondary)]">
            Leech threshold (lapses)
            <input
              type="number"
              min={2}
              max={10}
              value={effectiveConfig.leechThreshold}
              onChange={(e) =>
                updateWorkspaceSettings({
                  leechThresholdOverride: Math.max(2, Math.min(10, Number(e.target.value) || 4)),
                })
              }
              className="glass-input mt-1.5 w-full px-3 py-2 font-mono text-sm tabular-nums"
            />
          </label>

          <label className="block text-sm font-medium text-[var(--text-secondary)]">
            Target exam date (optional)
            <input
              type="date"
              value={settings.targetExamDate || settings.examDate || ''}
              onChange={(e) => {
                const v = e.target.value || null;
                updateWorkspaceSettings({ targetExamDate: v, examDate: v });
              }}
              className="glass-input mt-1.5 w-full px-3 py-2 font-mono text-sm"
            />
          </label>

          <label className="block text-sm font-medium text-[var(--text-secondary)]">
            Reading speed baseline (WPM)
            <input
              type="number"
              min={80}
              max={500}
              step={10}
              value={settings.baselineWpm ?? 220}
              onChange={(e) =>
                updateWorkspaceSettings({
                  baselineWpm: Math.max(80, Math.min(500, Number(e.target.value) || 220)),
                })
              }
              className="glass-input mt-1.5 w-full px-3 py-2 font-mono text-sm tabular-nums"
            />
          </label>
        </div>

        <div className="flex flex-wrap gap-5 border-t border-[var(--border-hairline)] pt-4 text-sm text-[var(--text-secondary)]">
          <label className="inline-flex items-center gap-2">
            <input
              type="checkbox"
              checked={settings.confidenceEnabled}
              onChange={(e) => updateWorkspaceSettings({ confidenceEnabled: e.target.checked })}
              className="h-4 w-4 accent-[var(--stripe-accent)]"
            />
            Optional confidence rating
          </label>
          <label className="inline-flex items-center gap-2">
            <input
              type="checkbox"
              checked={settings.smartConfidenceFade !== false}
              onChange={(e) => updateWorkspaceSettings({ smartConfidenceFade: e.target.checked })}
              className="h-4 w-4 accent-[var(--stripe-accent)]"
            />
            Smart confidence fade-out
          </label>
          <label className="inline-flex items-center gap-2">
            <input
              type="checkbox"
              checked={Boolean(settings.blindRecallDefault)}
              onChange={(e) => updateWorkspaceSettings({ blindRecallDefault: e.target.checked })}
              className="h-4 w-4 accent-[var(--stripe-accent)]"
            />
            Default to Blind Recall
          </label>
          <label className="inline-flex items-center gap-2">
            <input
              type="checkbox"
              checked={settings.frqEnabled !== false}
              onChange={(e) => updateWorkspaceSettings({ frqEnabled: e.target.checked })}
              className="h-4 w-4 accent-[var(--stripe-accent)]"
            />
            Enable FRQ Synthesis mode
          </label>
          <label className="inline-flex items-center gap-2">
            <input
              type="checkbox"
              checked={settings.shuffleOptions}
              onChange={(e) => updateWorkspaceSettings({ shuffleOptions: e.target.checked })}
              className="h-4 w-4 accent-[var(--stripe-accent)]"
            />
            Shuffle answer options
          </label>
          <label className="inline-flex items-center gap-2">
            <input
              type="checkbox"
              checked={settings.rotateVariants}
              onChange={(e) => updateWorkspaceSettings({ rotateVariants: e.target.checked })}
              className="h-4 w-4 accent-[var(--stripe-accent)]"
            />
            Rotate question variants
          </label>
        </div>
      </section>

      {/* Backups & Authoring Schemas */}
      <section className="glass-panel rounded-2xl p-5 sm:p-6 space-y-4">
        <h2 className="text-base font-semibold tracking-tight text-[var(--text-primary)]">Backups &amp; authoring schemas</h2>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleExportBackup}
            className="btn-glass inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[var(--text-secondary)]"
          >
            <Download className="h-3.5 w-3.5" />
            Export workspace backup
          </button>
          <label className="btn-glass inline-flex cursor-pointer items-center gap-2 px-3.5 py-2 text-xs font-medium text-[var(--text-secondary)]">
            <Upload className="h-3.5 w-3.5" />
            Import workspace backup
            <input type="file" accept="application/json" onChange={handleImportBackup} className="sr-only" />
          </label>
          <button
            type="button"
            onClick={() => void copyAuthoringBrief('questions')}
            className="btn-glass inline-flex items-center gap-1.5 px-3 py-2 text-xs text-[var(--text-secondary)]"
          >
            <Copy className="h-3.5 w-3.5" />
            Copy question schema
          </button>
          <button
            type="button"
            onClick={() => void copyAuthoringBrief('cards')}
            className="btn-glass inline-flex items-center gap-1.5 px-3 py-2 text-xs text-[var(--text-secondary)]"
          >
            <Copy className="h-3.5 w-3.5" />
            Copy card schema
          </button>
        </div>
      </section>

      {/* Share links manager */}
      <section className="glass-panel rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-[var(--text-primary)]">Shared snapshots</h2>
            <p className="text-xs text-[var(--text-muted)]">
              Manage read-only snapshot links published from your account.
            </p>
          </div>
          <button
            type="button"
            onClick={openShareModal}
            className="btn-glass inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)]"
          >
            <Link2 className="h-3.5 w-3.5" />
            New share link
          </button>
        </div>

        {!user ? (
          <p className="text-xs text-[var(--text-muted)]">Sign in to publish and manage snapshot share links.</p>
        ) : shares.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">You haven&apos;t published any share links yet.</p>
        ) : (
          <div className="divide-y divide-[var(--border-hairline)]">
            {shares.map((s) => (
              <div key={s.token} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                <div className="min-w-0">
                  <div className={`truncate font-medium ${s.revokedAt ? 'line-through text-[var(--text-muted)]' : 'text-[var(--text-primary)]'}`}>
                    {s.title}
                  </div>
                  <div className="text-[var(--text-muted)] tabular-nums">
                    {s.questionCount} Q · {s.cardCount} cards · {s.revokedAt ? 'Revoked' : new Date(s.createdAt).toLocaleDateString()}
                  </div>
                </div>
                {!s.revokedAt && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        const url = `${window.location.origin}${window.location.pathname}#/share/${s.token}`;
                        void navigator.clipboard.writeText(url).catch(() => {});
                        pushToast('Share URL copied', 'success');
                      }}
                      className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                      aria-label="Copy link"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setRevokeTarget(s.token)}
                      className="rounded p-1.5 text-[var(--text-muted)] hover:bg-[var(--state-due-soft)] hover:text-[var(--state-due)]"
                      aria-label="Revoke link"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Account */}
      <section className="glass-panel rounded-2xl p-5 sm:p-6 space-y-4">
        <h2 className="text-base font-semibold tracking-tight text-[var(--text-primary)]">Account &amp; sync</h2>
        {!user ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-[var(--text-secondary)]">
              Currently in local guest mode. Sign in with any email to sync across devices.
            </p>
            <button
              type="button"
              onClick={() => openAuthModal('register')}
              className="btn-primary px-4 py-2 text-xs"
            >
              Sign in / Create account
            </button>
          </div>
        ) : (
          <div className="space-y-5">
            <form onSubmit={handleSaveProfile} className="flex flex-wrap items-end gap-3">
              <label className="text-xs font-medium text-[var(--text-secondary)]">
                Display name
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="glass-input mt-1 block w-60 px-3 py-1.5 text-sm"
                />
              </label>
              <button
                type="submit"
                className="btn-glass px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)]"
              >
                Save name
              </button>
              <button
                type="button"
                onClick={() => void logoutAccount()}
                className="ml-auto rounded-lg border border-[var(--state-due)]/35 px-3.5 py-1.5 text-xs font-medium text-[var(--state-due)] hover:bg-[var(--state-due-soft)]"
              >
                Sign out
              </button>
            </form>

            <form onSubmit={handleChangePassword} className="grid grid-cols-1 gap-3 border-t border-[var(--border-hairline)] pt-4 sm:grid-cols-3 sm:items-end">
              <label className="text-xs font-medium text-[var(--text-secondary)]">
                Current password
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="glass-input mt-1 block w-full px-3 py-1.5 text-sm"
                />
              </label>
              <label className="text-xs font-medium text-[var(--text-secondary)]">
                New password
                <input
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="glass-input mt-1 block w-full px-3 py-1.5 text-sm"
                />
              </label>
              <button
                type="submit"
                disabled={pwBusy}
                className="btn-primary px-4 py-2 text-xs"
              >
                {pwBusy ? 'Updating...' : 'Update password'}
              </button>
            </form>

            {!user.emailVerifiedAt ? (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-hairline)] pt-4 text-xs">
                <span className="text-[var(--text-muted)]">
                  Email not verified yet{!smtpConfigured ? ' (SMTP not configured on this server)' : ' — verify to unlock your free Chapter-1 PDF trial.'}
                </span>
                {smtpConfigured && (
                  <button
                    type="button"
                    disabled={verifyBusy}
                    onClick={async () => {
                      setVerifyBusy(true);
                      try {
                        await api.requestVerification();
                        pushToast('Verification email sent. Check your inbox.', 'success');
                      } catch (err) {
                        pushToast((err as Error).message || 'Could not send email.', 'error');
                      } finally {
                        setVerifyBusy(false);
                      }
                    }}
                    className="btn-glass px-3 py-1.5 font-medium text-[var(--text-primary)]"
                  >
                    {verifyBusy ? 'Sending...' : 'Send verification email'}
                  </button>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-1.5 border-t border-[var(--border-hairline)] pt-4 text-xs text-[var(--state-mastered)]">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Email verified
              </div>
            )}
          </div>
        )}
      </section>

      {/* Billing & Prepaid AI Credits */}
      <section className="glass-panel rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold tracking-tight text-[var(--text-primary)]">
              <Coins className="h-4 w-4 text-[var(--accent-text)]" />
              Prepaid AI credits
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              Core study, spaced repetition, BYO uploads, and self-graded FRQs stay free forever. Credits only pay for heavy AI PDF ingestion, extra variant packs, and optional AI FRQ grading.
            </p>
          </div>
          {user && (
            <div className="text-right">
              <div className="text-[11px] text-[var(--text-muted)]">Balance</div>
              <div className="font-mono text-2xl font-semibold tabular-nums text-[var(--text-primary)]">
                {balanceCredits.toFixed(2)} <span className="text-xs font-normal text-[var(--text-muted)]">cr</span>
              </div>
            </div>
          )}
        </div>

        {!user ? (
          <p className="text-xs text-[var(--text-muted)]">
            Sign in to view your credit balance, free Chapter-1 trial eligibility, and credit packs.
          </p>
        ) : billingLoading ? (
          <p className="text-xs text-[var(--text-muted)]">Loading billing details...</p>
        ) : (
          <div className="space-y-5">
            <div className="text-xs text-[var(--text-secondary)]">
              Free Chapter-1 trial (capped at {trialPageCap} pages):{' '}
              <span className={trialEligible ? 'text-[var(--state-mastered)] font-medium' : 'text-[var(--text-muted)]'}>
                {trialEligible ? 'Available' : trialReason || 'Already used'}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {creditPacks.map((pack) => (
                <div
                  key={pack.id}
                  className="flex flex-col justify-between rounded-xl border border-[var(--glass-line)] bg-[var(--bg-canvas)]/45 p-4"
                >
                  <div>
                    <div className="text-sm font-semibold text-[var(--text-primary)]">{pack.label}</div>
                    <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-[var(--text-primary)]">
                      ${pack.priceUsd}
                    </div>
                    <div className="text-xs text-[var(--text-muted)] tabular-nums">
                      {pack.credits.toLocaleString()} credits · one-time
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
                    className="btn-glass mt-4 w-full py-2 text-xs font-medium text-[var(--text-primary)] disabled:opacity-50"
                  >
                    {checkoutBusy === pack.id
                      ? 'Opening...'
                      : !stripeConfigured || !pack.stripePriceConfigured
                      ? 'Stripe not configured'
                      : 'Buy credits'}
                  </button>
                </div>
              ))}
            </div>

            {ledger.length > 0 && (
              <div className="border-t border-[var(--border-hairline)] pt-4">
                <h3 className="text-xs font-medium text-[var(--text-muted)]">Recent credit ledger</h3>
                <div className="mt-2 divide-y divide-[var(--border-hairline)]">
                  {ledger.slice(0, 8).map((entry) => {
                    const cr = entry.deltaMicros / 100;
                    return (
                      <div key={entry.id} className="flex items-center justify-between py-2 text-xs">
                        <div>
                          <span className="text-[var(--text-primary)]">{entry.reason}</span>
                          <span className="ml-2 text-[var(--text-muted)] tabular-nums">
                            {new Date(entry.createdAt).toLocaleDateString()}
                          </span>
                        </div>
                        <span
                          className={`font-mono tabular-nums ${
                            cr >= 0 ? 'text-[var(--state-mastered)]' : 'text-[var(--text-secondary)]'
                          }`}
                        >
                          {cr >= 0 ? '+' : ''}
                          {cr.toFixed(2)} cr
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Release & Walkthrough */}
      <section className="glass-panel flex flex-wrap items-center justify-between gap-4 rounded-2xl p-5 sm:p-6">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-[var(--text-primary)]">
            Osmosis {APP_RELEASE_LABEL}
          </h2>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            {APP_RELEASE_CHANNEL} release. Replay the interactive tour anytime, or use the Feedback button to report bugs and ideas.
          </p>
        </div>
        <button
          type="button"
          onClick={requestWelcomeTour}
          className="btn-glass inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          <Compass className="h-3.5 w-3.5" />
          Replay walkthrough
        </button>
      </section>

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        title="Revoke share link"
        message="This link will immediately return a revoked message to anyone who opens it."
        confirmLabel="Revoke"
        destructive
        onConfirm={() => {
          if (revokeTarget) void revokeShareLink(revokeTarget);
          setRevokeTarget(null);
        }}
        onCancel={() => setRevokeTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(pendingBackup)}
        title="Restore workspace backup"
        message={`Overwrite the contents of "${activeWorkspace.name}" with ${pendingBackup?.questions.length || 0} question(s) and ${pendingBackup?.cards.length || 0} card(s) from this backup?`}
        confirmLabel="Restore backup"
        destructive
        onConfirm={() => {
          if (pendingBackup) {
            mutateActiveWorkspace((ws) => ({
              ...pendingBackup,
              id: ws.id,
              updatedAt: new Date().toISOString(),
            }));
            pushToast('Backup restored into active workspace', 'success');
          }
          setPendingBackup(null);
        }}
        onCancel={() => setPendingBackup(null)}
      />
    </div>
  );
}
