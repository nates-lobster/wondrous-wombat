import React from 'react';
import { Modal } from './Modal';
import { Z_DIALOG } from './Portal';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={title}
      size="sm"
      zIndex={Z_DIALOG}
      footer={
        <>
          <button
            type="button"
            onClick={onCancel}
            className="btn-glass whitespace-nowrap shrink-0 px-3.5 py-2 text-sm font-medium text-[var(--text-secondary)]"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            data-autofocus
            onClick={onConfirm}
            className={`whitespace-nowrap shrink-0 px-3.5 py-2 text-sm font-medium ${
              destructive ? 'btn-danger' : 'btn-primary'
            }`}
          >
            {confirmLabel}
          </button>
        </>
      }
    >
      <p className="text-sm leading-relaxed text-[var(--text-secondary)]">{message}</p>
    </Modal>
  );
}
