import React, { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { ACCENT_PRESETS } from '../../core/contrast';
import {
  ALL_STUDY_MODES,
  STUDY_MODE_META,
  STRICTNESS_PRESETS,
  modesToSettingsPatch,
} from '../../core/engine';
import type {
  RunCountOption,
  StrictnessPresetId,
  StudyContentMode,
  WorkspaceSettings,
} from '../../core/types';
import { Modal } from './Modal';
import { LiquidSegmented } from './LiquidControls';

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
  defaultName?: string;
}

/**
 * Calm, single-screen form for creating a new workspace.
 * Only name is required — color, study modes, exam date, and pacing are optional.
 */
export function WorkspaceFormModal({
  open,
  onClose,
  onCreate,
  defaultName = '',
}: WorkspaceFormModalProps) {
  const [name, setName] = useState(defaultName);
  const [modes, setModes] = useState<StudyContentMode[]>(['cards', 'mcq', 'frq']);
  const [color, setColor] = useState<string | null>(null);
  const [examDate, setExamDate] = useState('');
  const [passesToMaster, setPassesToMaster] = useState(2);
  const [strictnessPreset, setStrictnessPreset] = useState<StrictnessPresetId>('standard');
  const [defaultCount, setDefaultCount] = useState<RunCountOption>(10);
  const [showMore, setShowMore] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(defaultName);
    setModes(['cards', 'mcq', 'frq']);
    setColor(null);
    setExamDate('');
    setPassesToMaster(2);
    setStrictnessPreset('standard');
    setDefaultCount(10);
    setShowMore(false);
  }, [open, defaultName]);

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

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New workspace"
      description="Only the name is required — customize the rest if you like."
      size="md"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="btn-glass px-3.5 py-2 text-xs font-medium text-[var(--text-secondary)]"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="new-workspace-form"
            disabled={!name.trim()}
            className="btn-primary px-4 py-2 text-xs font-medium disabled:opacity-50"
          >
            Create workspace
          </button>
        </>
      }
    >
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
            className="glass-input mt-1.5 w-full px-3 py-2 text-sm"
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
                className="glass-input h-9 flex-1 min-w-0 px-2.5 font-mono text-xs"
              />
              {examDate && (
                <button
                  type="button"
                  onClick={() => setExamDate('')}
                  className="btn-glass h-9 px-2.5 text-[11px] shrink-0"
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
    </Modal>
  );
}
