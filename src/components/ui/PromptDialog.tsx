import React, { useEffect, useId, useState } from 'react';
import { Modal } from './Modal';
import { Z_DIALOG } from './Portal';

interface PromptDialogProps {
  open: boolean;
  title: string;
  label: string;
  defaultValue?: string;
  placeholder?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: (value: string) => void;
  onCancel: () => void;
}

export function PromptDialog({
  open,
  title,
  label,
  defaultValue = '',
  placeholder = '',
  confirmLabel = 'Save',
  cancelLabel = 'Cancel',
  onConfirm,
  onCancel,
}: PromptDialogProps) {
  const [value, setValue] = useState(defaultValue);
  const formId = useId();

  useEffect(() => {
    if (open) setValue(defaultValue);
  }, [open, defaultValue]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = value.trim();
    if (!trimmed) return;
    onConfirm(trimmed);
  };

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
            type="submit"
            form={formId}
            disabled={!value.trim()}
            className="btn-primary whitespace-nowrap shrink-0 px-3.5 py-2 text-sm"
          >
            {confirmLabel}
          </button>
        </>
      }
    >
      <form id={formId} onSubmit={handleSubmit}>
        <label className="block text-sm font-medium text-[var(--text-secondary)]">
          {label}
          <input
            type="text"
            data-autofocus
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={placeholder}
            maxLength={80}
            className="glass-input mt-2 w-full px-3 py-2 text-sm"
          />
        </label>
      </form>
    </Modal>
  );
}
