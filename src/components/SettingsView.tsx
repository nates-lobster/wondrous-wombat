import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Coins,
  Compass,
  Copy,
  Download,
  Link2,
  Minus,
  Monitor,
  Moon,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Sun,
  Trash2,
  Upload,
  Wifi,
  WifiOff,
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
import {
  FileText,
  MessageSquarePlus,
  Search,
} from 'lucide-react';
import {
  APP_RELEASE_CHANNEL,
  APP_RELEASE_LABEL,
  readHideVersion,
  requestOpenChangelog,
  requestUpdateTour,
  requestWelcomeTour,
  writeHideVersion,
} from '../core/version';
import { applyPWAUpdate, getPWAState, subscribePWAState } from '../core/pwa';
import { api } from '../core/storage';
import { useOsmosis } from '../context/OsmosisContext';
import { PWAInstallButton } from './PWAInstallButton';
import { useToast } from './ui/ToastProvider';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { ReviewConfigGuideModal } from './ReviewConfigGuideModal';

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
    isOnline,
    syncStatus,
    pendingMutationCount,
    lastSyncedAt,
    syncNow,
    openAuthModal,
    logoutAccount,
    updateAccountProfile,
    shares,
    revokeShareLink,
    openShareModal,
    smtpConfigured,
  } = useOsmosis();
  const { pushToast } = useToast();
  const [pwaState, setPwaState] = useState(getPWAState);
  const [syncBusy, setSyncBusy] = useState(false);
  const [hideVersion, setHideVersion] = useState<boolean>(() => readHideVersion());
  const [guideOpen, setGuideOpen] = useState(false);

  useEffect(() => subscribePWAState(setPwaState), []);

  const [billingLoading, setBillingLoading] = useState(false);
  const [creditPacks, setCreditPacks] = useState<CreditPack[]>([]);
  const [balanceCredits, setBalanceCredits] = useState(0);
  const [signupBonusCredits, setSignupBonusCredits] = useState(50);
  const [eduBonusCredits, setEduBonusCredits] = useState(50);
  const [eduEmail, setEduEmail] = useState<string | null>(null);
  const [eduEmailVerifiedAt, setEduEmailVerifiedAt] = useState<string | null>(null);
  const [eduInput, setEduInput] = useState('');
  const [eduBusy, setEduBusy] = useState(false);
  const [frqRateCredits, setFrqRateCredits] = useState(0.25);
  const [mcqExplainRateCredits, setMcqExplainRateCredits] = useState(0.1);
  const [billingSmtpConfigured, setBillingSmtpConfigured] = useState<boolean>(smtpConfigured);
  const [stripeConfigured, setStripeConfigured] = useState(false);
  const [ledger, setLedger] = useState<CreditLedgerEntry[]>([]);
  const [checkoutBusy, setCheckoutBusy] = useState<string | null>(null);
  const [verifyBusy, setVerifyBusy] = useState(false);

  useEffect(() => {
    setBillingSmtpConfigured(smtpConfigured);
  }, [smtpConfigured]);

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
        setSignupBonusCredits(p.signupBonusCredits ?? 50);
        setEduBonusCredits(p.eduBonusCredits ?? 50);
        setEduEmail(p.eduEmail ?? user.eduEmail ?? null);
        setEduEmailVerifiedAt(p.eduEmailVerifiedAt ?? user.eduEmailVerifiedAt ?? null);
        setEduInput((prev) => prev || p.eduEmail || user.eduEmail || (user.email.toLowerCase().includes('.edu') ? user.email : ''));
        if (typeof p.smtpConfigured === 'boolean') setBillingSmtpConfigured(p.smtpConfigured);
        setFrqRateCredits(p.frqAiGradeCostCredits ?? 0.25);
        setMcqExplainRateCredits(p.mcqExplainCostCredits ?? 0.1);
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
            Dark Slate is default. Switch to Warm Lab Paper light mode or system preference anytime; accents are WCAG contrast-checked automatically.
          </p>
        </div>

        <div className="tactile-track grid grid-cols-3 gap-1 p-1 max-w-sm" role="group" aria-label="Appearance theme">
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
                className={`flex items-center justify-center gap-1.5 py-2 text-sm font-medium transition-colors ${
                  themeMode === id
                    ? 'tactile-thumb-accent'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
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
            <span className="text-sm font-medium text-[var(--text-secondary)]">Primary accent</span>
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
                  className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium transition-colors ${
                    active ? 'tactile-thumb-accent' : 'btn-glass text-[var(--text-secondary)]'
                  }`}
                >
                  <span className="h-3 w-3 shrink-0 border border-[var(--border-strong)]" style={{ backgroundColor: p.hex }} />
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

      {/* Learning engine & review pace — unified flat tactile rows */}
      <section className="glass-panel rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-[var(--text-primary)]">
              Review schedule &amp; defaults
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              Tune how spaced repetition schedules reviews and behaves during runs for {activeWorkspace.name}.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setGuideOpen(true)}
            className="btn-primary inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium whitespace-nowrap"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Guided setup
          </button>
        </div>

        {/* Pace presets */}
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
              className={`p-3.5 text-left transition-colors ${
                settings.strictnessPreset === preset.id
                  ? 'tactile-thumb-accent'
                  : 'glass-interactive'
              }`}
            >
              <div className="text-sm font-semibold">{preset.label}</div>
              <div className="mt-0.5 text-[11px] tabular-nums opacity-80">
                {Math.round(preset.targetRetention * 100)}% target · {preset.passesToMaster} pass
                {preset.passesToMaster === 1 ? '' : 'es'}
              </div>
              <p className="mt-1.5 text-xs opacity-80">{preset.description}</p>
            </button>
          ))}
        </div>

        {/* Unified numeric & schedule rows */}
        <div className="divide-y divide-[var(--border-hairline)] border border-[var(--border-base)] bg-[var(--bg-canvas)]/35">
          {/* Default run length */}
          <div className="flex flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--text-primary)]">Default run length</div>
              <div className="text-[11px] text-[var(--text-muted)]">
                Number of questions pre-selected when starting a study session.
              </div>
            </div>
            <div className="tactile-track inline-flex shrink-0 flex-wrap gap-0.5 p-0.5">
              {RUN_COUNT_OPTIONS.map((opt) => (
                <button
                  key={String(opt.value)}
                  type="button"
                  aria-pressed={settings.defaultCount === opt.value}
                  onClick={() =>
                    updateWorkspaceSettings({ defaultCount: opt.value as RunCountOption })
                  }
                  className={`px-2.5 py-1 text-xs font-mono tabular-nums transition-colors ${
                    settings.defaultCount === opt.value
                      ? 'tactile-thumb-accent'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {opt.value === 'all' ? 'All' : opt.value}
                </button>
              ))}
            </div>
          </div>

          {/* Target recall */}
          <div className="flex flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--text-primary)]">Target recall</div>
              <div className="text-[11px] text-[var(--text-muted)]">
                Higher values schedule reviews sooner (70%–98%).
              </div>
            </div>
            <div className="tactile-track inline-flex shrink-0 items-center p-0.5">
              <button
                type="button"
                aria-label="Decrease target recall"
                onClick={() =>
                  updateWorkspaceSettings({
                    targetRetentionOverride:
                      Math.max(70, Math.round(effectiveConfig.targetRetention * 100) - 2) / 100,
                  })
                }
                className="inline-flex h-7 w-7 items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <span className="min-w-[60px] text-center font-mono text-xs font-semibold tabular-nums text-[var(--text-primary)]">
                {Math.round(effectiveConfig.targetRetention * 100)}%
              </span>
              <button
                type="button"
                aria-label="Increase target recall"
                onClick={() =>
                  updateWorkspaceSettings({
                    targetRetentionOverride:
                      Math.min(98, Math.round(effectiveConfig.targetRetention * 100) + 2) / 100,
                  })
                }
                className="inline-flex h-7 w-7 items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Known-question mix */}
          <div className="flex flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--text-primary)]">Known-question mix</div>
              <div className="text-[11px] text-[var(--text-muted)]">
                Share of mastered questions mixed into Recommended runs (0%–50%).
              </div>
            </div>
            <div className="tactile-track inline-flex shrink-0 items-center p-0.5">
              <button
                type="button"
                aria-label="Decrease known-question mix"
                onClick={() =>
                  updateWorkspaceSettings({ knownMixPct: Math.max(0, settings.knownMixPct - 5) })
                }
                className="inline-flex h-7 w-7 items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <span className="min-w-[60px] text-center font-mono text-xs font-semibold tabular-nums text-[var(--text-primary)]">
                {settings.knownMixPct}%
              </span>
              <button
                type="button"
                aria-label="Increase known-question mix"
                onClick={() =>
                  updateWorkspaceSettings({ knownMixPct: Math.min(50, settings.knownMixPct + 5) })
                }
                className="inline-flex h-7 w-7 items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Passes required to master */}
          <div className="flex flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--text-primary)]">Passes to master</div>
              <div className="text-[11px] text-[var(--text-muted)]">
                Successful reviews required before an item becomes Mastered.
              </div>
            </div>
            <div className="tactile-track inline-flex shrink-0 items-center p-0.5">
              <button
                type="button"
                aria-label="Decrease passes to master"
                onClick={() =>
                  updateWorkspaceSettings({
                    passesToMasterOverride: Math.max(1, effectiveConfig.passesToMaster - 1),
                  })
                }
                className="inline-flex h-7 w-7 items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <span className="min-w-[60px] text-center font-mono text-xs font-semibold tabular-nums text-[var(--text-primary)]">
                {effectiveConfig.passesToMaster}
              </span>
              <button
                type="button"
                aria-label="Increase passes to master"
                onClick={() =>
                  updateWorkspaceSettings({
                    passesToMasterOverride: Math.min(5, effectiveConfig.passesToMaster + 1),
                  })
                }
                className="inline-flex h-7 w-7 items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Leech threshold */}
          <div className="flex flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--text-primary)]">Frequently missed threshold</div>
              <div className="text-[11px] text-[var(--text-muted)]">
                Misses before Osmosis flags a question for extra attention.
              </div>
            </div>
            <div className="tactile-track inline-flex shrink-0 items-center p-0.5">
              <button
                type="button"
                aria-label="Decrease leech threshold"
                onClick={() =>
                  updateWorkspaceSettings({
                    leechThresholdOverride: Math.max(2, effectiveConfig.leechThreshold - 1),
                  })
                }
                className="inline-flex h-7 w-7 items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <span className="min-w-[60px] text-center font-mono text-xs font-semibold tabular-nums text-[var(--text-primary)]">
                {effectiveConfig.leechThreshold}
              </span>
              <button
                type="button"
                aria-label="Increase leech threshold"
                onClick={() =>
                  updateWorkspaceSettings({
                    leechThresholdOverride: Math.min(10, effectiveConfig.leechThreshold + 1),
                  })
                }
                className="inline-flex h-7 w-7 items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Idle auto-pause */}
          <div className="flex flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--text-primary)]">Idle auto-pause</div>
              <div className="text-[11px] text-[var(--text-muted)]">
                Pause the session timer automatically after inactivity.
              </div>
            </div>
            <div className="tactile-track inline-flex shrink-0 items-center p-0.5">
              <button
                type="button"
                aria-label="Decrease idle auto-pause"
                onClick={() =>
                  updateWorkspaceSettings({
                    idleTimeoutSec: Math.max(30, settings.idleTimeoutSec - 15),
                  })
                }
                className="inline-flex h-7 w-7 items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <span className="min-w-[60px] text-center font-mono text-xs font-semibold tabular-nums text-[var(--text-primary)]">
                {settings.idleTimeoutSec}s
              </span>
              <button
                type="button"
                aria-label="Increase idle auto-pause"
                onClick={() =>
                  updateWorkspaceSettings({
                    idleTimeoutSec: Math.min(600, settings.idleTimeoutSec + 15),
                  })
                }
                className="inline-flex h-7 w-7 items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Reading speed baseline */}
          <div className="flex flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--text-primary)]">Reading speed baseline</div>
              <div className="text-[11px] text-[var(--text-muted)]">
                Used to normalize answer timing for stem length.{' '}
                <button
                  type="button"
                  onClick={() => setGuideOpen(true)}
                  className="font-medium text-[var(--accent-text)] hover:underline"
                >
                  Measure mine
                </button>
              </div>
            </div>
            <div className="tactile-track inline-flex shrink-0 items-center p-0.5">
              <button
                type="button"
                aria-label="Decrease reading speed"
                onClick={() =>
                  updateWorkspaceSettings({
                    baselineWpm: Math.max(80, (settings.baselineWpm ?? 220) - 10),
                  })
                }
                className="inline-flex h-7 w-7 items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <span className="min-w-[72px] text-center font-mono text-xs font-semibold tabular-nums text-[var(--text-primary)]">
                {settings.baselineWpm ?? 220} wpm
              </span>
              <button
                type="button"
                aria-label="Increase reading speed"
                onClick={() =>
                  updateWorkspaceSettings({
                    baselineWpm: Math.min(500, (settings.baselineWpm ?? 220) + 10),
                  })
                }
                className="inline-flex h-7 w-7 items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Target exam date */}
          <div className="flex flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--text-primary)]">Target exam date</div>
              <div className="text-[11px] text-[var(--text-muted)]">
                Optional countdown anchor for this workspace.
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <input
                type="date"
                aria-label="Target exam date"
                value={settings.targetExamDate || settings.examDate || ''}
                onChange={(e) => {
                  const v = e.target.value || null;
                  updateWorkspaceSettings({ targetExamDate: v, examDate: v });
                }}
                className="glass-input h-8 px-2.5 font-mono text-xs"
              />
              {(settings.targetExamDate || settings.examDate) && (
                <button
                  type="button"
                  onClick={() =>
                    updateWorkspaceSettings({ targetExamDate: null, examDate: null })
                  }
                  className="btn-glass h-8 px-2.5 text-[11px]"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          {/* Uniform On/Off behavior rows */}
          {(
            [
              {
                key: 'confidenceEnabled',
                label: 'Confidence rating',
                desc: 'Ask Guess / Unsure / Sure before revealing the answer.',
                value: settings.confidenceEnabled,
                onChange: (v: boolean) => updateWorkspaceSettings({ confidenceEnabled: v }),
              },
              {
                key: 'smartConfidenceFade',
                label: 'Smart confidence fade-out',
                desc: 'Skip the prompt once your recall confidence stabilizes.',
                value: settings.smartConfidenceFade !== false,
                onChange: (v: boolean) => updateWorkspaceSettings({ smartConfidenceFade: v }),
              },
              {
                key: 'blindRecallDefault',
                label: 'Hide choices first by default',
                desc: 'Cover answer choices until you press R to reveal them.',
                value: Boolean(settings.blindRecallDefault),
                onChange: (v: boolean) => updateWorkspaceSettings({ blindRecallDefault: v }),
              },
              {
                key: 'frqEnabled',
                label: 'Free Response',
                desc: 'Show Free Response in Overview and navigation.',
                value: settings.frqEnabled !== false,
                onChange: (v: boolean) => updateWorkspaceSettings({ frqEnabled: v }),
              },
              {
                key: 'shuffleOptions',
                label: 'Shuffle answer options',
                desc: 'Randomize choice order on every attempt.',
                value: settings.shuffleOptions,
                onChange: (v: boolean) => updateWorkspaceSettings({ shuffleOptions: v }),
              },
              {
                key: 'rotateVariants',
                label: 'Rotate question variants',
                desc: 'Alternate phrasing when the same concept returns.',
                value: settings.rotateVariants,
                onChange: (v: boolean) => updateWorkspaceSettings({ rotateVariants: v }),
              },
            ] as const
          ).map((toggle) => (
            <div
              key={toggle.key}
              className="flex flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <div className="text-xs font-medium text-[var(--text-primary)]">{toggle.label}</div>
                <div className="text-[11px] text-[var(--text-muted)]">{toggle.desc}</div>
              </div>
              <div
                className="tactile-track inline-flex shrink-0 gap-0.5 p-0.5"
                role="group"
                aria-label={toggle.label}
              >
                <button
                  type="button"
                  aria-pressed={!toggle.value}
                  onClick={() => toggle.onChange(false)}
                  className={`px-3 py-1 text-xs font-medium transition-colors ${
                    !toggle.value
                      ? 'tactile-thumb-accent'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Off
                </button>
                <button
                  type="button"
                  aria-pressed={toggle.value}
                  onClick={() => toggle.onChange(true)}
                  className={`px-3 py-1 text-xs font-medium transition-colors ${
                    toggle.value
                      ? 'tactile-thumb-accent'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  On
                </button>
              </div>
            </div>
          ))}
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

      {/* Offline support & standalone install */}
      <section className="glass-panel rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-[var(--text-primary)]">
              Offline &amp; app install
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              Your app shell and study data stay cached locally in IndexedDB so Osmosis opens and saves reviews with zero internet connection. Changes sync across tabs automatically.
            </p>
          </div>
          <PWAInstallButton />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-[var(--glass-line)] bg-[var(--bg-canvas)]/45 p-3.5">
            <div className="text-[11px] text-[var(--text-muted)]">Connection</div>
            <div className="mt-1 flex items-center gap-1.5 text-sm font-medium text-[var(--text-primary)]">
              {isOnline ? (
                <>
                  <Wifi className="h-3.5 w-3.5 text-[var(--state-mastered)]" />
                  Online
                </>
              ) : (
                <>
                  <WifiOff className="h-3.5 w-3.5 text-[var(--state-learning)]" />
                  Offline
                </>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-[var(--glass-line)] bg-[var(--bg-canvas)]/45 p-3.5">
            <div className="text-[11px] text-[var(--text-muted)]">App shell cache</div>
            <div className="mt-1 text-sm font-medium text-[var(--text-primary)]">
              {pwaState.offlineReady
                ? 'Ready offline'
                : pwaState.registered
                ? 'Service worker active'
                : pwaState.supported
                ? 'Preparing cache...'
                : 'Browser storage only'}
            </div>
          </div>

          <div className="rounded-xl border border-[var(--glass-line)] bg-[var(--bg-canvas)]/45 p-3.5">
            <div className="text-[11px] text-[var(--text-muted)]">Pending sync queue</div>
            <div className="mt-1 font-mono text-sm font-medium tabular-nums text-[var(--text-primary)]">
              {user ? `${pendingMutationCount} update${pendingMutationCount === 1 ? '' : 's'}` : 'Local guest mode'}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-hairline)] pt-3.5 text-xs text-[var(--text-muted)]">
          <span>
            {user
              ? lastSyncedAt
                ? `Last synced ${new Date(lastSyncedAt).toLocaleString()}`
                : syncStatus === 'offline'
                ? 'Waiting for connection to sync'
                : 'Not synced yet'
              : 'Guest data is stored locally on this device.'}
          </span>
          <div className="flex items-center gap-2">
            {pwaState.needRefresh && (
              <button
                type="button"
                onClick={() => void applyPWAUpdate()}
                className="btn-glass inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--text-primary)]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Reload update
              </button>
            )}
            {user && (
              <button
                type="button"
                disabled={syncBusy || !isOnline}
                onClick={async () => {
                  setSyncBusy(true);
                  try {
                    await syncNow();
                  } finally {
                    setSyncBusy(false);
                  }
                }}
                className="btn-glass inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncBusy ? 'animate-spin' : ''}`} />
                {syncBusy ? 'Syncing...' : 'Sync now'}
              </button>
            )}
          </div>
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
                  Email not verified yet{!smtpConfigured ? ' (SMTP not configured on this server)' : ' — verify your address to protect your account.'}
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
              Core study, spaced repetition, BYO uploads, and self-graded FRQs stay free forever. 1 credit = $0.01 USD (800-page textbook ≈ $3.00 / 300 cr).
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
            Sign in to claim your 100-credit free trial (50 cr on sign-up + 50 cr with a verified .edu email) and manage credit packs.
          </p>
        ) : billingLoading ? (
          <p className="text-xs text-[var(--text-muted)]">Loading billing details...</p>
        ) : (
          <div className="space-y-5">
            <div className="rounded-xl border border-[var(--glass-line)] bg-[var(--bg-canvas)]/45 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-medium text-[var(--text-primary)]">
                  Free trial ({signupBonusCredits + eduBonusCredits} credits max · ~1–2 chapters)
                </span>
                <span className="font-mono text-[11px] text-[var(--text-muted)]">
                  FRQ grade: {frqRateCredits.toFixed(2)} cr · MCQ explain: {mcqExplainRateCredits.toFixed(2)} cr
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
                <div className="inline-flex items-center gap-1.5 text-[var(--state-mastered)]">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>{signupBonusCredits} cr sign-up bonus granted</span>
                </div>
                {eduEmailVerifiedAt ? (
                  <div className="inline-flex items-center gap-1.5 text-[var(--state-mastered)]">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>
                      +{eduBonusCredits} cr .edu bonus granted{eduEmail ? ` (${eduEmail})` : ''}
                    </span>
                  </div>
                ) : (
                  <span className="text-[var(--text-secondary)]">
                    +{eduBonusCredits} cr available with a verified academic (.edu / .ac) email
                  </span>
                )}
              </div>

              {!eduEmailVerifiedAt && (
                <form
                  className="flex flex-wrap items-center gap-2 pt-1"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const trimmed = eduInput.trim();
                    if (!trimmed) return;
                    setEduBusy(true);
                    try {
                      await api.requestEduVerification(trimmed);
                      setEduEmail(trimmed);
                      pushToast(`Verification link sent to ${trimmed}. Check your inbox.`, 'success');
                    } catch (err) {
                      pushToast((err as Error).message || 'Could not send .edu verification email.', 'error');
                    } finally {
                      setEduBusy(false);
                    }
                  }}
                >
                  <input
                    type="email"
                    value={eduInput}
                    onChange={(e) => setEduInput(e.target.value)}
                    placeholder="you@university.edu"
                    disabled={!billingSmtpConfigured || eduBusy}
                    className="glass-input min-w-[210px] flex-1 px-3 py-1.5 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={!billingSmtpConfigured || eduBusy || !eduInput.trim()}
                    className="btn-glass px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] disabled:opacity-50"
                  >
                    {eduBusy
                      ? 'Sending...'
                      : !billingSmtpConfigured
                      ? 'Email sender not configured'
                      : `Verify .edu (+${eduBonusCredits} cr)`}
                  </button>
                </form>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {creditPacks.map((pack) => {
                const perCredit = pack.pricePerCreditUsd ?? pack.priceUsd / Math.max(1, pack.credits);
                return (
                  <div
                    key={pack.id}
                    className="flex flex-col justify-between rounded-xl border border-[var(--glass-line)] bg-[var(--bg-canvas)]/45 p-4"
                  >
                    <div>
                      <div className="flex items-baseline justify-between gap-2">
                        <div className="text-sm font-semibold text-[var(--text-primary)]">{pack.label}</div>
                        {pack.badge && (
                          <span className="font-mono text-[10px] font-medium text-[var(--accent-text)]">
                            {pack.badge}
                          </span>
                        )}
                      </div>
                      <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-[var(--text-primary)]">
                        ${pack.priceUsd}
                      </div>
                      <div className="text-xs text-[var(--text-muted)] tabular-nums">
                        {pack.credits.toLocaleString()} credits · ${perCredit.toFixed(4)}/cr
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
                );
              })}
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

      {/* Release, Changelog, Tours & Feedback */}
      <section className="glass-panel rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold tracking-tight text-[var(--text-primary)]">
              Release &amp; changelog · <span className="font-mono">{APP_RELEASE_LABEL}</span>
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              {APP_RELEASE_CHANNEL} build. View release notes, replay walkthroughs, or send feedback inside the Changelog modal.
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)] shrink-0">
            <input
              type="checkbox"
              checked={hideVersion}
              onChange={(e) => {
                const next = e.target.checked;
                setHideVersion(next);
                writeHideVersion(next);
              }}
              className="h-4 w-4 accent-[var(--stripe-accent)]"
            />
            Hide version number in sidebar
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-hairline)] pt-4">
          <button
            type="button"
            onClick={() => requestOpenChangelog('changelog')}
            className="btn-primary inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium whitespace-nowrap"
          >
            <FileText className="h-3.5 w-3.5" />
            Open changelog
          </button>
          <button
            type="button"
            onClick={() => requestOpenChangelog('feedback')}
            className="btn-glass inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] whitespace-nowrap"
          >
            <MessageSquarePlus className="h-3.5 w-3.5 text-[var(--accent-text)]" />
            Send feedback
          </button>
          <button
            type="button"
            onClick={requestUpdateTour}
            className="btn-glass inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] whitespace-nowrap"
          >
            <Search className="h-3.5 w-3.5" />
            Show me what&apos;s new
          </button>
          <button
            type="button"
            onClick={requestWelcomeTour}
            className="btn-glass inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] whitespace-nowrap"
          >
            <Compass className="h-3.5 w-3.5" />
            Replay onboarding
          </button>
        </div>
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

      <ReviewConfigGuideModal
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
        settings={settings}
        workspaceName={activeWorkspace.name}
        onApply={(patch) => {
          updateWorkspaceSettings(patch);
          pushToast('Review settings updated from guided setup', 'success');
        }}
      />
    </div>
  );
}
