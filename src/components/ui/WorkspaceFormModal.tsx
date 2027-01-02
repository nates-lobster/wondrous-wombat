import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Coins, Download, FileJson, Gift, Globe, Search, Upload } from 'lucide-react';
import { ACCENT_PRESETS } from '../../core/contrast';
import {
  ALL_STUDY_MODES,
  STUDY_MODE_META,
  STRICTNESS_PRESETS,
  modesToSettingsPatch,
} from '../../core/engine';
import {
  parseWorkspaceBackupFile,
  type ParsedWorkspaceBackup,
} from '../../core/backup';
import { api } from '../../core/storage';
import type { RewardStatus, SharedLibrarySetSummary } from '../../core/rewards';
import { useOsmosis } from '../../context/OsmosisContext';
import { useToast } from './ToastProvider';
import type {
  RunCountOption,
  StrictnessPresetId,
  StudyContentMode,
  Workspace,
  WorkspaceSettings,
} from '../../core/types';
import { Modal } from './Modal';
import { LiquidSegmented, LiquidSwitch } from './LiquidControls';

export function StudyModeChecklist({
  selected,
  onChange,
  compact = false,
}: {
  selected: StudyContentMode[];
  onChange: (next: StudyContentMode[]) => void;
  compact?: boolean;
}) {
  const toggle = (mode: StudyContentMode) => {
    const exists = selected.includes(mode);
    if (exists) {
      if (selected.length <= 1) return; // Always keep at least one mode enabled
      onChange(selected.filter((m) => m !== mode));
    } else {
      onChange(ALL_STUDY_MODES.filter((m) => m === mode || selected.includes(m)));
    }
  };

  return (
    <div className={compact ? 'grid grid-cols-1 gap-2 sm:grid-cols-3' : 'space-y-2'}>
      {ALL_STUDY_MODES.map((mode) => {
        const meta = STUDY_MODE_META[mode];
        const checked = selected.includes(mode);
        const lockedLast = checked && selected.length === 1;
        return (
          <button
            key={mode}
            type="button"
            role="checkbox"
            aria-checked={checked}
            onClick={() => toggle(mode)}
            title={lockedLast ? 'Keep at least one study mode selected' : undefined}
            className={`flex w-full items-start gap-3 rounded-xl border text-left transition-colors ${
              compact ? 'p-2.5' : 'p-3'
            } ${
              checked
                ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                : 'border-[var(--glass-line)] bg-[var(--bg-canvas)]/45 text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
            }`}
          >
            <span
              aria-hidden="true"
              className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-md border transition-colors ${
                checked
                  ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]'
                  : 'border-[var(--border-strong)] bg-transparent'
              }`}
            >
              {checked && <Check className="h-3 w-3 stroke-[2.5]" />}
            </span>
            <span className="min-w-0">
              <span className="block text-xs font-semibold leading-tight text-[var(--text-primary)]">
                {compact ? meta.shortLabel : meta.label}
              </span>
              {!compact && (
                <span className="mt-0.5 block text-[11px] leading-snug text-[var(--text-muted)]">
                  {meta.description}
                </span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function ColorSwatchRow({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (hex: string | null) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={() => onChange(null)}
        aria-pressed={value === null}
        className={`h-7 rounded-full px-3 text-[11px] font-medium border transition-colors ${
          value === null
            ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
            : 'border-[var(--border-base)] bg-[var(--bg-canvas)]/50 text-[var(--text-muted)] hover:text-[var(--text-primary)]'
        }`}
      >
        Default
      </button>
      {ACCENT_PRESETS.map((preset) => {
        const active = value?.toLowerCase() === preset.hex.toLowerCase();
        return (
          <button
            key={preset.hex}
            type="button"
            onClick={() => onChange(preset.hex)}
            aria-label={`${preset.label} color`}
            aria-pressed={active}
            title={preset.label}
            className={`relative flex h-7 w-7 items-center justify-center rounded-full border-2 transition-transform ${
              active
                ? 'border-[var(--text-primary)] scale-105'
                : 'border-transparent hover:scale-105'
            }`}
            style={{ backgroundColor: preset.hex }}
          >
            {active && <Check className="h-3.5 w-3.5 text-[#090b0e] stroke-[2.5]" />}
          </button>
        );
      })}
    </div>
  );
}

interface WorkspaceFormModalProps {
  open: boolean;
  onClose: () => void;
  onCreate: (name: string, settingsPatch: Partial<WorkspaceSettings>) => void;
  onImport?: (workspace: Workspace, opts: { name?: string; includeProgress: boolean }) => void;
  defaultName?: string;
}

/**
 * Calm, single-screen form for creating a new workspace or importing a workspace backup (.json file).
 */
export function WorkspaceFormModal({
  open,
  onClose,
  onCreate,
  onImport,
  defaultName = '',
}: WorkspaceFormModalProps) {
  const { user, cloneSharedWorkspace, openAuthModal } = useOsmosis();
  const { pushToast } = useToast();

  const [formMode, setFormMode] = useState<'create' | 'import' | 'library'>('create');
  const [name, setName] = useState(defaultName);
  const [modes, setModes] = useState<StudyContentMode[]>(['cards', 'mcq', 'frq']);
  const [color, setColor] = useState<string | null>(null);
  const [examDate, setExamDate] = useState('');
  const [passesToMaster, setPassesToMaster] = useState(2);
  const [strictnessPreset, setStrictnessPreset] = useState<StrictnessPresetId>('standard');
  const [defaultCount, setDefaultCount] = useState<RunCountOption>(10);
  const [showMore, setShowMore] = useState(false);

  // Import state (file upload only — no paste)
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [parsedBackup, setParsedBackup] = useState<ParsedWorkspaceBackup | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [importName, setImportName] = useState('');
  const [importIncludeProgress, setImportIncludeProgress] = useState(true);

  // Shared Library picker state
  const [libSets, setLibSets] = useState<SharedLibrarySetSummary[]>([]);
  const [libLoading, setLibLoading] = useState(false);
  const [libError, setLibError] = useState<string | null>(null);
  const [libQuery, setLibQuery] = useState('');
  const [libClaimingId, setLibClaimingId] = useState<string | null>(null);
  const [rewardStatus, setRewardStatus] = useState<RewardStatus | null>(null);

  useEffect(() => {
    if (!open) return;
    setFormMode('create');
    setName(defaultName);
    setModes(['cards', 'mcq', 'frq']);
    setColor(null);
    setExamDate('');
    setPassesToMaster(2);
    setStrictnessPreset('standard');
    setDefaultCount(10);
    setShowMore(false);
    setFileName('');
    setParsedBackup(null);
    setImportError(null);
    setImportName('');
    setImportIncludeProgress(true);
    setLibQuery('');
    setLibError(null);
  }, [open, defaultName]);

  useEffect(() => {
    if (!open || formMode !== 'library') return;
    let active = true;
    setLibLoading(true);
    setLibError(null);
    api
      .listLibrarySets()
      .then((res) => {
        if (!active) return;
        setLibSets(Array.isArray(res.sets) ? res.sets : []);
      })
      .catch((err) => {
        if (!active) return;
        setLibError((err as Error).message || 'Could not load Shared Library.');
      })
      .finally(() => {
        if (active) setLibLoading(false);
      });
    if (user) {
      api
        .getRewardStatus()
        .then((s) => {
          if (active) setRewardStatus(s);
        })
        .catch(() => {
          if (active) setRewardStatus(null);
        });
    } else {
      setRewardStatus(null);
    }
    return () => {
      active = false;
    };
  }, [open, formMode, user]);

  const filteredLibSets = useMemo(() => {
    const q = libQuery.trim().toLowerCase();
    if (!q) return libSets;
    return libSets.filter((s) => `${s.title} ${s.description} ${s.subject}`.toLowerCase().includes(q));
  }, [libSets, libQuery]);

  const handleClaimLibrarySet = async (item: SharedLibrarySetSummary, useFreeUnlock = false) => {
    if (item.creditPrice > 0 && !user) {
      onClose();
      openAuthModal('register');
      return;
    }
    setLibClaimingId(item.id);
    try {
      const res = await api.claimLibrarySet(item.id, useFreeUnlock);
      if (res.rewardStatus) setRewardStatus(res.rewardStatus);
      cloneSharedWorkspace(res.snapshot);
      pushToast(`Added "${item.title}" from Shared Library.`, 'success');
      onClose();
    } catch (err) {
      pushToast((err as Error).message || 'Could not add this library set.', 'error');
    } finally {
      setLibClaimingId(null);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = name.trim();
    if (!clean) return;
    const patch: Partial<WorkspaceSettings> = {
      ...modesToSettingsPatch(modes),
      accentColor: color,
      targetExamDate: examDate || null,
      examDate: examDate || null,
      passesToMasterOverride: passesToMaster,
      strictnessPreset,
      defaultCount,
    };
    onCreate(clean, patch);
    onClose();
  };

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportError(null);
    setFileName(file.name);
    try {
      const text = await file.text();
      const { parsed, error } = parseWorkspaceBackupFile(text);
      if (error || !parsed) {
        setParsedBackup(null);
        setImportError(error || 'Could not read workspace backup file.');
        return;
      }
      setParsedBackup(parsed);
      setImportName(parsed.workspace.name);
      setImportIncludeProgress(parsed.hasProgress);
    } catch {
      setParsedBackup(null);
      setImportError('Could not read the selected file.');
    }
  };

  const handleCommitImport = () => {
    if (!parsedBackup || !onImport) return;
    onImport(parsedBackup.workspace, {
      name: importName.trim() || parsedBackup.workspace.name,
      includeProgress: parsedBackup.hasProgress ? importIncludeProgress : false,
    });
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        formMode === 'create'
          ? 'New workspace'
          : formMode === 'import'
          ? 'Import workspace'
          : 'Shared Library'
      }
      description={
        formMode === 'create'
          ? 'Only the name is required — customize the rest if you like.'
          : formMode === 'import'
          ? 'Upload an Osmosis workspace backup (.json) file to add it as a workspace.'
          : 'Pick a curated set to add directly as a new workspace.'
      }
      size="md"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="btn-glass rounded-full px-4 py-2 text-xs font-medium text-[var(--text-secondary)]"
          >
            {formMode === 'library' ? 'Close' : 'Cancel'}
          </button>
          {formMode === 'create' && (
            <button
              type="submit"
              form="new-workspace-form"
              disabled={!name.trim()}
              className="btn-primary rounded-full px-4 py-2 text-xs font-medium disabled:opacity-50"
            >
              Create workspace
            </button>
          )}
          {formMode === 'import' && (
            <button
              type="button"
              onClick={handleCommitImport}
              disabled={!parsedBackup || !onImport}
              className="btn-primary rounded-full px-4 py-2 text-xs font-medium disabled:opacity-50"
            >
              Import workspace
            </button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <LiquidSegmented<'create' | 'import' | 'library'>
          ariaLabel="Add workspace method"
          fullWidth
          size="sm"
          tone="accent"
          value={formMode}
          onChange={setFormMode}
          options={[
            { value: 'create', label: 'Create new' },
            ...(onImport ? [{ value: 'import' as const, label: 'Backup' }] : []),
            { value: 'library', label: 'Library' },
          ]}
        />

        {formMode === 'library' ? (
          <div className="space-y-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="search"
                value={libQuery}
                onChange={(e) => setLibQuery(e.target.value)}
                placeholder="Search Shared Library sets..."
                className="glass-input w-full rounded-full py-2 pl-10 pr-4 text-sm"
              />
            </div>

            {libLoading ? (
              <div className="rounded-2xl border border-[var(--glass-line)] p-6 text-center text-xs text-[var(--text-muted)]">
                Loading sets...
              </div>
            ) : libError ? (
              <div className="rounded-2xl border border-[var(--state-due)]/35 bg-[var(--state-due-soft)] p-4 text-center text-xs text-[var(--state-due)]">
                {libError}
              </div>
            ) : filteredLibSets.length === 0 ? (
              <div className="rounded-2xl border border-[var(--glass-line)] p-8 text-center space-y-1.5">
                <Globe className="mx-auto h-6 w-6 text-[var(--text-muted)]" />
                <div className="text-xs text-[var(--text-muted)]">
                  {libSets.length === 0
                    ? 'No Shared Library sets published yet.'
                    : 'No sets match your search.'}
                </div>
              </div>
            ) : (
              <div className="max-h-72 space-y-2 overflow-y-auto pr-0.5">
                {filteredLibSets.map((item) => {
                  const isFree = item.creditPrice <= 0;
                  const busy = libClaimingId === item.id;
                  const hasFreeToken = (rewardStatus?.freeLibraryUnlocks || 0) > 0;
                  const freeEligible = !isFree && (!user || hasFreeToken);
                  const counts: string[] = [];
                  if (item.questionCount > 0) counts.push(`${item.questionCount} Q`);
                  if (item.cardCount > 0) counts.push(`${item.cardCount} cards`);
                  if (item.frqCount > 0) counts.push(`${item.frqCount} FRQ`);
                  return (
                    <div
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--glass-line)] bg-[var(--bg-subtle)]/30 p-3.5"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-semibold text-[var(--text-primary)]">
                            {item.title}
                          </span>
                          <span
                            className={`inline-flex shrink-0 items-center gap-1 font-mono text-[11px] font-semibold tabular-nums ${
                              isFree || freeEligible ? 'text-[var(--state-mastered)]' : 'text-amber-300'
                            }`}
                          >
                            {isFree ? (
                              'Free'
                            ) : freeEligible ? (
                              <>
                                <span className="line-through font-normal text-[var(--text-muted)]">
                                  {item.creditPrice} cr
                                </span>
                                <span>Free</span>
                              </>
                            ) : (
                              <>
                                <Coins className="h-3 w-3" />
                                {item.creditPrice}
                              </>
                            )}
                          </span>
                        </div>
                        <div className="truncate text-[11px] text-[var(--text-muted)] tabular-nums">
                          {item.subject}
                          {counts.length > 0 ? ` · ${counts.join(' · ')}` : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {freeEligible && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleClaimLibrarySet(item, Boolean(user))}
                            className="btn-primary inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-semibold disabled:opacity-50"
                          >
                            <Gift className="h-3 w-3" />
                            {busy ? 'Claiming...' : user ? 'Claim free' : 'Sign up free'}
                          </button>
                        )}
                        {(isFree || user) && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleClaimLibrarySet(item, false)}
                            className={`${
                              isFree || !freeEligible ? 'btn-primary' : 'btn-glass'
                            } inline-flex items-center gap-1 rounded-full px-3.5 py-1.5 text-[11px] font-semibold disabled:opacity-50`}
                          >
                            <Download className="h-3 w-3" />
                            {busy ? 'Adding...' : isFree ? 'Add' : `${item.creditPrice} cr`}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : formMode === 'create' ? (
          <form id="new-workspace-form" onSubmit={handleSubmit} className="space-y-4">
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Workspace name
              <input
                type="text"
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Organic Chemistry II"
                maxLength={60}
                required
                className="glass-input mt-1.5 w-full rounded-xl px-3 py-2 text-sm"
              />
            </label>

            <div className="space-y-1.5">
              <div className="text-xs font-medium text-[var(--text-secondary)]">Study modes</div>
              <StudyModeChecklist selected={modes} onChange={setModes} compact />
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-medium text-[var(--text-secondary)]">Accent color (optional)</div>
              <ColorSwatchRow value={color} onChange={setColor} />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Exam date (optional)
                <div className="mt-1.5 flex items-center gap-1.5">
                  <input
                    type="date"
                    value={examDate}
                    onChange={(e) => setExamDate(e.target.value)}
                    className="glass-input h-9 flex-1 min-w-0 rounded-xl px-2.5 font-mono text-xs"
                  />
                  {examDate && (
                    <button
                      type="button"
                      onClick={() => setExamDate('')}
                      className="btn-glass h-9 rounded-full px-2.5 text-[11px] shrink-0"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </label>

              <div className="space-y-1.5">
                <div className="text-xs font-medium text-[var(--text-secondary)]">Passes to master</div>
                <LiquidSegmented<number>
                  ariaLabel="Passes to master"
                  fullWidth
                  circular
                  size="sm"
                  tone="accent"
                  value={passesToMaster}
                  onChange={setPassesToMaster}
                  options={[1, 2, 3].map((p) => ({
                    value: p,
                    label: `${p}×`,
                  }))}
                />
              </div>
            </div>

            <div className="border-t border-[var(--border-hairline)] pt-3">
              <button
                type="button"
                onClick={() => setShowMore((v) => !v)}
                className="text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                {showMore ? 'Hide extra preferences' : 'More preferences (optional)'}
              </button>

              {showMore && (
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <div className="text-xs font-medium text-[var(--text-secondary)]">Review strictness</div>
                    <LiquidSegmented<StrictnessPresetId>
                      ariaLabel="Review strictness"
                      fullWidth
                      size="sm"
                      tone="accent"
                      value={strictnessPreset}
                      onChange={setStrictnessPreset}
                      options={Object.values(STRICTNESS_PRESETS).map((preset) => ({
                        value: preset.id,
                        label: preset.label,
                      }))}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-xs font-medium text-[var(--text-secondary)]">Session length</div>
                    <LiquidSegmented<RunCountOption>
                      ariaLabel="Session length"
                      fullWidth
                      circular
                      size="sm"
                      tone="accent"
                      value={defaultCount}
                      onChange={setDefaultCount}
                      options={([5, 10, 20, 'all'] as RunCountOption[]).map((cnt) => ({
                        value: cnt,
                        label: <span className="font-mono tabular-nums">{cnt === 'all' ? 'All' : cnt}</span>,
                      }))}
                    />
                  </div>
                </div>
              )}
            </div>
          </form>
        ) : (
          <div className="space-y-4">
            <div
              role="button"
              tabIndex={0}
              onClick={() => fileRef.current?.click()}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  fileRef.current?.click();
                }
              }}
              className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-subtle)]/25 px-5 py-8 text-center transition-colors hover:border-[var(--accent)] hover:bg-[var(--bg-subtle)]/45"
            >
              <input
                ref={fileRef}
                type="file"
                accept="application/json,.json"
                onChange={(e) => void handleFilePick(e)}
                className="hidden"
              />
              {parsedBackup ? (
                <FileJson className="h-6 w-6 text-[var(--accent-text)]" />
              ) : (
                <Upload className="h-6 w-6 text-[var(--accent-text)]" />
              )}
              <div className="text-sm font-medium text-[var(--text-primary)]">
                {fileName || 'Choose a workspace backup (.json)'}
              </div>
              <div className="text-xs text-[var(--text-muted)]">
                {parsedBackup ? 'Click to pick a different file' : 'Select a file from your device'}
              </div>
            </div>

            {importError && (
              <div className="rounded-2xl border border-[var(--state-due)]/35 bg-[var(--state-due-soft)] px-3.5 py-2.5 text-xs text-[var(--state-due)]">
                {importError}
              </div>
            )}

            {parsedBackup && (
              <div className="space-y-3 rounded-2xl border border-[var(--glass-line)] bg-[var(--bg-subtle)]/35 p-4">
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Workspace name
                  <input
                    type="text"
                    value={importName}
                    onChange={(e) => setImportName(e.target.value)}
                    maxLength={60}
                    className="glass-input mt-1 w-full rounded-xl px-3 py-2 text-sm"
                  />
                </label>

                <div className="text-xs text-[var(--text-muted)] tabular-nums">
                  {parsedBackup.questionCount} MCQs · {parsedBackup.frqCount} FRQs · {parsedBackup.cardCount} cards ·{' '}
                  {parsedBackup.chapterCount} chapter{parsedBackup.chapterCount === 1 ? '' : 's'}
                </div>

                {parsedBackup.hasProgress && (
                  <div className="flex items-center justify-between gap-3 border-t border-[var(--glass-line)] pt-3">
                    <div>
                      <div className="text-xs font-medium text-[var(--text-primary)]">
                        Include saved progress
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        Turn off to start this workspace fresh.
                      </div>
                    </div>
                    <LiquidSwitch
                      checked={importIncludeProgress}
                      onChange={setImportIncludeProgress}
                      ariaLabel="Include saved progress"
                      size="sm"
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
