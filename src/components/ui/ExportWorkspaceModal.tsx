import React, { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import type { Workspace } from '../../core/types';
import { downloadWorkspaceBackup } from '../../core/backup';
import { Modal } from './Modal';
import { LiquidSwitch } from './LiquidControls';
import { useToast } from './ToastProvider';

interface ExportWorkspaceModalProps {
  open: boolean;
  onClose: () => void;
  workspace: Workspace;
}

export function ExportWorkspaceModal({
  open,
  onClose,
  workspace,
}: ExportWorkspaceModalProps) {
  const { pushToast } = useToast();
  const [includeProgress, setIncludeProgress] = useState(true);

  useEffect(() => {
    if (open) setIncludeProgress(true);
  }, [open]);

  const frqCount = workspace.frqPrompts?.length || 0;

  const handleExport = () => {
    downloadWorkspaceBackup(workspace, includeProgress);
    pushToast(
      includeProgress
        ? `Exported "${workspace.name}" backup with progress.`
        : `Exported "${workspace.name}" backup (content only).`,
      'success'
    );
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Export workspace backup"
      description="Download a .json backup of your questions, FRQs, cards, settings, and presets."
      size="sm"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="btn-glass rounded-full px-4 py-2 text-xs font-medium text-[var(--text-secondary)]"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleExport}
            className="btn-primary inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-medium"
          >
            <Download className="h-3.5 w-3.5" />
            Export backup
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="rounded-2xl border border-[var(--glass-line)] bg-[var(--bg-subtle)]/40 px-4 py-3 text-xs text-[var(--text-secondary)] tabular-nums">
          <div className="font-semibold text-[var(--text-primary)]">{workspace.name}</div>
          <div className="mt-0.5 text-[var(--text-muted)]">
            {workspace.questions.length} MCQs · {frqCount} FRQs · {workspace.cards.length} cards
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--glass-line)] bg-[var(--bg-subtle)]/30 px-4 py-3">
          <div className="min-w-0">
            <div className="text-xs font-medium text-[var(--text-primary)]">
              Include study progress
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
              {includeProgress
                ? 'Saves review history, mastery levels, FRQ attempts, and sessions.'
                : 'Exports clean questions, FRQs, and cards with zero history.'}
            </div>
          </div>
          <LiquidSwitch
            checked={includeProgress}
            onChange={setIncludeProgress}
            ariaLabel="Include study progress"
            size="sm"
          />
        </div>
      </div>
    </Modal>
  );
}
