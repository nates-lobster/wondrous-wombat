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
  TabletDockPosition,
  ThemeMode,
  Workspace,
} from '../core/types';
import {
  RUN_COUNT_OPTIONS,
  STRICTNESS_PRESETS,
  canShareWorkspace,
  getEnabledModes,
  modesToSettingsPatch,
  resolveEffectiveConfig,
} from '../core/engine';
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
import { ColorSwatchRow, StudyModeChecklist } from './ui/WorkspaceFormModal';
import { ExportWorkspaceModal } from './ui/ExportWorkspaceModal';
import { LiquidSegmented, LiquidSlider, LiquidSwitch } from './ui/LiquidControls';

export function SettingsView() {
  const {
    themeMode,
    setThemeMode,
    accentColor,
    setAccentColor,
    guardedAccent,
    tabletDockPosition,
    setTabletDockPosition,
    activeWorkspace,
    renameWorkspace,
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
    refreshAccount,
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
  const [workspaceNameDraft, setWorkspaceNameDraft] = useState(activeWorkspace.name);

  useEffect(() => {
    setWorkspaceNameDraft(activeWorkspace.name);
  }, [activeWorkspace.id, activeWorkspace.name]);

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
  const [eduCodeSentTo, setEduCodeSentTo] = useState<string | null>(null);
  const [eduCodeInput, setEduCodeInput] = useState('');
  const [eduVerifyBusy, setEduVerifyBusy] = useState(false);
  const [frqRateCredits, setFrqRateCredits] = useState(0.25);
  const [mcqExplainRateCredits, setMcqExplainRateCredits] = useState(0.1);
  const [billingSmtpConfigured, setBillingSmtpConfigured] = useState<boolean>(smtpConfigured);
  const [stripeConfigured, setStripeConfigured] = useState(false);
  const [ledger, setLedger] = useState<CreditLedgerEntry[]>([]);
  const [checkoutBusy, setCheckoutBusy] = useState<string | null>(null);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [emailCodeSent, setEmailCodeSent] = useState(false);
  const [emailCodeInput, setEmailCodeInput] = useState('');
  const [emailVerifyBusy, setEmailVerifyBusy] = useState(false);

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
  const [exportOpen, setExportOpen] = useState(false);

  const settings = activeWorkspace.settings;
  const effectiveConfig = resolveEffectiveConfig(settings);

  const handleExportBackup = () => {
    setExportOpen(true);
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

        <LiquidSegmented<ThemeMode>
          ariaLabel="Appearance theme"
          fullWidth
          size="md"
          value={themeMode}
          onChange={setThemeMode}
          className="max-w-sm"
          options={[
            { value: 'dark', label: <span className="inline-flex items-center gap-1.5"><Moon className="h-3.5 w-3.5" />Dark</span> },
            { value: 'light', label: <span className="inline-flex items-center gap-1.5"><Sun className="h-3.5 w-3.5" />Light</span> },
            { value: 'system', label: <span className="inline-flex items-center gap-1.5"><Monitor className="h-3.5 w-3.5" />System</span> },
          ]}
        />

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
                  className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
                    active ? 'liquid-thumb-accent rounded-full' : 'btn-glass rounded-full text-[var(--text-secondary)]'
                  }`}
                >
                  <span className="h-3 w-3 shrink-0 rounded-full border border-[var(--border-strong)]" style={{ backgroundColor: p.hex }} />
                  {p.label}
                </button>
              );
            })}
            <label className="btn-glass inline-flex cursor-pointer items-center gap-2 rounded-full px-3 py-1 text-xs text-[var(--text-secondary)]">
              Custom
              <input
                type="color"
                value={accentColor}
                onChange={(e) => setAccentColor(e.target.value)}
                aria-label="Custom accent color"
                className="h-5 w-5 cursor-pointer rounded-full border-0 bg-transparent p-0"
              />
            </label>
          </div>
          {guardedAccent.adjusted && (
            <p className="text-xs text-[var(--state-learning)]">
              Automatically adjusted tone for legible contrast against this surface.
            </p>
          )}
        </div>

        <div className="flex flex-col gap-2.5 border-t border-[var(--border-hairline)] pt-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="text-sm font-medium text-[var(--text-secondary)]">Tablet dock action button</div>
            <p className="text-xs text-[var(--text-muted)]">
              Keep the action button centered or move it to a bottom corner closer to your thumb on tablets.
            </p>
          </div>
          <LiquidSegmented<TabletDockPosition>
            ariaLabel="Tablet dock action button position"
            size="sm"
            tone="accent"
            equalWidth
            value={tabletDockPosition}
            onChange={setTabletDockPosition}
            className="shrink-0"
            options={[
              { value: 'left', label: 'Left', ariaLabel: 'Left corner' },
              { value: 'center', label: 'Center', ariaLabel: 'Center' },
              { value: 'right', label: 'Right', ariaLabel: 'Right corner' },
            ]}
          />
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
              className={`rounded-xl p-3.5 text-left transition-colors ${
                settings.strictnessPreset === preset.id
                  ? 'tactile-thumb-accent rounded-xl'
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
        <div className="divide-y divide-[var(--border-hairline)] overflow-hidden rounded-xl border border-[var(--glass-line)] bg-[var(--bg-canvas)]/35">
          {/* Workspace name */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const clean = workspaceNameDraft.trim();
              if (!clean || clean === activeWorkspace.name) return;
              renameWorkspace(activeWorkspace.id, clean);
            }}
            className="flex flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--text-primary)]">Workspace name</div>
              <div className="text-[11px] text-[var(--text-muted)]">
                Display name shown in your workspace switcher and overview.
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <input
                type="text"
                aria-label="Workspace name"
                value={workspaceNameDraft}
                onChange={(e) => setWorkspaceNameDraft(e.target.value)}
                maxLength={80}
                className="glass-input w-48 sm:w-56 px-3 py-1.5 text-xs"
              />
              <button
                type="submit"
                disabled={!workspaceNameDraft.trim() || workspaceNameDraft.trim() === activeWorkspace.name}
                className="btn-glass rounded-full px-3.5 py-1.5 text-xs font-medium disabled:opacity-40"
              >
                Rename
              </button>
            </div>
          </form>

          {/* Default run length */}
          <div className="flex flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--text-primary)]">Default run length</div>
              <div className="text-[11px] text-[var(--text-muted)]">
                Number of questions pre-selected when starting a study session.
              </div>
            </div>
            <LiquidSegmented<RunCountOption>
              ariaLabel="Default run length"
              circular
              size="sm"
              tone="accent"
              value={settings.defaultCount}
              onChange={(val) => updateWorkspaceSettings({ defaultCount: val })}
              options={RUN_COUNT_OPTIONS.map((opt) => ({
                value: opt.value as RunCountOption,
                label: (
                  <span className="font-mono tabular-nums">
                    {opt.value === 'all' ? 'All' : opt.value}
                  </span>
                ),
              }))}
            />
          </div>

          {/* Target recall */}
          <div className="flex flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--text-primary)]">Target recall</div>
              <div className="text-[11px] text-[var(--text-muted)]">
                Higher values schedule reviews sooner (70%–98%).
              </div>
            </div>
            <LiquidSlider
              ariaLabel="Target recall"
              min={70}
              max={98}
              step={2}
              value={Math.round(effectiveConfig.targetRetention * 100)}
              formatValue={(v) => `${v}%`}
              onChange={(v) =>
                updateWorkspaceSettings({
                  targetRetentionOverride: v / 100,
                })
              }
            />
          </div>

          {/* Known-question mix */}
          <div className="flex flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--text-primary)]">Known-question mix</div>
              <div className="text-[11px] text-[var(--text-muted)]">
                Share of mastered questions mixed into Recommended runs (0%–50%).
              </div>
            </div>
            <LiquidSlider
              ariaLabel="Known-question mix"
              min={0}
              max={50}
              step={5}
              value={settings.knownMixPct}
              formatValue={(v) => `${v}%`}
              onChange={(v) => updateWorkspaceSettings({ knownMixPct: v })}
            />
          </div>

          {/* Passes required to master */}
          <div className="flex flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--text-primary)]">Passes to master</div>
              <div className="text-[11px] text-[var(--text-muted)]">
                Successful reviews required before an item becomes Mastered.
              </div>
            </div>
            <LiquidSlider
              ariaLabel="Passes to master"
              min={1}
              max={5}
              step={1}
              showTicks
              value={effectiveConfig.passesToMaster}
              formatValue={(v) => `${v}×`}
              onChange={(v) => updateWorkspaceSettings({ passesToMasterOverride: v })}
            />
          </div>

          {/* Leech threshold */}
          <div className="flex flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--text-primary)]">Frequently missed threshold</div>
              <div className="text-[11px] text-[var(--text-muted)]">
                Misses before Osmosis flags a question for extra attention.
              </div>
            </div>
            <LiquidSlider
              ariaLabel="Frequently missed threshold"
              min={2}
              max={10}
              step={1}
              value={effectiveConfig.leechThreshold}
              formatValue={(v) => `${v} miss${v === 1 ? '' : 'es'}`}
              onChange={(v) => updateWorkspaceSettings({ leechThresholdOverride: v })}
            />
          </div>

          {/* Idle auto-pause */}
          <div className="flex flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--text-primary)]">Idle auto-pause</div>
              <div className="text-[11px] text-[var(--text-muted)]">
                Pause the session timer automatically after inactivity.
              </div>
            </div>
            <LiquidSlider
              ariaLabel="Idle auto-pause"
              min={30}
              max={600}
              step={15}
              value={settings.idleTimeoutSec}
              formatValue={(v) => `${v}s`}
              onChange={(v) => updateWorkspaceSettings({ idleTimeoutSec: v })}
            />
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
            <LiquidSlider
              ariaLabel="Reading speed baseline"
              min={80}
              max={500}
              step={10}
              value={settings.baselineWpm ?? 220}
              formatValue={(v) => `${v} wpm`}
              onChange={(v) => updateWorkspaceSettings({ baselineWpm: v })}
            />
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

          {/* Opinionated workspace study modes checklist + per-workspace accent color */}
          <div className="space-y-2.5 px-4 py-3.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <div className="text-xs font-medium text-[var(--text-primary)]">Study modes</div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  Keep only what this workspace uses.
                </div>
              </div>
            </div>
            <StudyModeChecklist
              compact
              selected={getEnabledModes(settings)}
              onChange={(next) => updateWorkspaceSettings(modesToSettingsPatch(next))}
            />
          </div>

          <div className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="text-xs font-medium text-[var(--text-primary)]">Workspace accent color</div>
              <div className="text-[11px] text-[var(--text-muted)]">
                Optional override for this workspace only.
              </div>
            </div>
            <ColorSwatchRow
              value={settings.accentColor ?? null}
              onChange={(hex) => updateWorkspaceSettings({ accentColor: hex })}
            />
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
              <LiquidSwitch
                checked={toggle.value}
                onChange={toggle.onChange}
                ariaLabel={toggle.label}
              />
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
          {canShareWorkspace(activeWorkspace) ? (
            <button
              type="button"
              onClick={openShareModal}
              className="btn-glass inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)]"
            >
              <Link2 className="h-3.5 w-3.5" />
              New share link
            </button>
          ) : (
            <span className="text-[11px] text-[var(--text-muted)]">
              Only packs you created can be shared
            </span>
          )}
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
                      className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                      aria-label="Copy link"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setRevokeTarget(s.token)}
                      className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--state-due-soft)] hover:text-[var(--state-due)]"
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
              <div className="space-y-3 border-t border-[var(--border-hairline)] pt-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-[var(--text-muted)]">
                    Email not verified yet{!smtpConfigured ? ' (SMTP not configured on this server)' : ' — verify your address to protect your account.'}
                  </span>
                  <button
                    type="button"
                    disabled={verifyBusy}
                    onClick={async () => {
                      setVerifyBusy(true);
                      try {
                        const res = await api.requestVerification();
                        setEmailCodeSent(true);
                        setEmailCodeInput('');
                        pushToast(
                          res.devCode
                            ? `Testing mode: verification code is ${res.devCode}`
                            : 'Verification code sent. Check your inbox.',
                          'success'
                        );
                      } catch (err) {
                        pushToast((err as Error).message || 'Could not send verification code.', 'error');
                      } finally {
                        setVerifyBusy(false);
                      }
                    }}
                    className="btn-glass px-3 py-1.5 font-medium text-[var(--text-primary)]"
                  >
                    {verifyBusy ? 'Sending...' : emailCodeSent ? 'Resend verification code' : 'Send verification code'}
                  </button>
                </div>

                {emailCodeSent && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const clean = emailCodeInput.replace(/\s+/g, '');
                      if (!/^\d{6}$/.test(clean)) {
                        pushToast('Enter the 6-digit verification code.', 'error');
                        return;
                      }
                      setEmailVerifyBusy(true);
                      try {
                        await api.verifyCode(clean, user.email);
                        await refreshAccount();
                        setEmailCodeSent(false);
                        setEmailCodeInput('');
                        pushToast('Email verified successfully.', 'success');
                      } catch (err) {
                        pushToast((err as Error).message || 'Invalid verification code.', 'error');
                      } finally {
                        setEmailVerifyBusy(false);
                      }
                    }}
                    className="flex flex-wrap items-center gap-2 pt-1"
                  >
                    <input
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      value={emailCodeInput}
                      onChange={(e) => setEmailCodeInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="6-digit code"
                      disabled={emailVerifyBusy}
                      className="glass-input w-36 px-3 py-1.5 font-mono text-xs tracking-widest text-center"
                    />
                    <button
                      type="submit"
                      disabled={emailVerifyBusy || emailCodeInput.length !== 6}
                      className="btn-primary rounded-lg px-3.5 py-1.5 text-xs font-semibold disabled:opacity-50"
                    >
                      {emailVerifyBusy ? 'Verifying...' : 'Verify code'}
                    </button>
                  </form>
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
              AI credits
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              Core study is free. 1 cr = $0.01 USD.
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
            Sign in to claim free trial credits (+50 cr on sign-up, +50 cr with .edu email).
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
                <div className="space-y-2.5 pt-1">
                  <form
                    className="flex flex-wrap items-center gap-2"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const trimmed = eduInput.trim();
                      if (!trimmed) return;
                      setEduBusy(true);
                      try {
                        const res = await api.requestEduVerification(trimmed);
                        const sentEmail = res.eduEmail || trimmed;
                        setEduEmail(sentEmail);
                        setEduCodeSentTo(sentEmail);
                        setEduCodeInput('');
                        pushToast(`6-digit verification code sent to ${sentEmail}.`, 'success');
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
                        : eduCodeSentTo
                        ? 'Resend code'
                        : `Send code (+${eduBonusCredits} cr)`}
                    </button>
                  </form>

                  {eduCodeSentTo && (
                    <form
                      className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--glass-line)] bg-[var(--bg-surface)]/50 p-2.5"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        const cleanCode = eduCodeInput.replace(/\s+/g, '');
                        if (!/^\d{6}$/.test(cleanCode)) {
                          pushToast('Enter the 6-digit code sent to your .edu email.', 'warning');
                          return;
                        }
                        setEduVerifyBusy(true);
                        try {
                          const res = await api.verifyEduCode(cleanCode, eduCodeSentTo);
                          setEduEmailVerifiedAt(new Date().toISOString());
                          setEduEmail(res.eduEmail || eduCodeSentTo);
                          setEduCodeSentTo(null);
                          setEduCodeInput('');
                          if (res.eduBonusGranted) {
                            setBalanceCredits((prev) => prev + (res.creditsGranted || eduBonusCredits));
                          }
                          await refreshAccount();
                          pushToast(
                            res.eduBonusGranted
                              ? `.edu verified! +${res.creditsGranted || eduBonusCredits} credits unlocked.`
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
                      <span className="text-[11px] text-[var(--text-muted)]">
                        Enter code sent to {eduCodeSentTo} (expires in 15 min)
                      </span>
                    </form>
                  )}
                </div>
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
          <div className="inline-flex items-center gap-2.5 text-xs text-[var(--text-secondary)] shrink-0">
            <span>Show version number in sidebar</span>
            <LiquidSwitch
              checked={!hideVersion}
              onChange={(checked) => {
                const nextHidden = !checked;
                setHideVersion(nextHidden);
                writeHideVersion(nextHidden);
              }}
              ariaLabel="Show version number in sidebar"
            />
          </div>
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
      <ExportWorkspaceModal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        workspace={activeWorkspace}
      />
    </div>
  );
}
