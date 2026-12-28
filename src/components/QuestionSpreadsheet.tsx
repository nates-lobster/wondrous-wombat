import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Columns3,
  Copy,
  Download,
  Maximize2,
  Plus,
  Search,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import type { FrqPrompt, FrqRubricClaim, Question, StrictnessConfig } from '../core/types';
import { getEffectiveStage, getStageLabel } from '../core/engine';
import { createInitialProgress } from '../core/seed';
import { Portal, Z_MODAL } from './ui/Portal';

export type SpreadsheetEntity = 'mcq' | 'frq';

interface QuestionSpreadsheetProps {
  initialEntity?: SpreadsheetEntity;
  questions: Question[];
  frqPrompts?: FrqPrompt[];
  allChapters: string[];
  effectiveConfig: StrictnessConfig;
  selectedIds: Set<string>;
  onToggleSelect: (id: string) => void;
  onSelectAll: (ids: string[]) => void;
  onUpdateQuestion: (id: string, patch: Partial<Question>) => void;
  onAddQuestion: (q: Question) => void;
  onDuplicateQuestions: (ids: string[]) => void;
  onDeleteSelected?: () => void;
  onOpenFullEditor: (q: Question) => void;
  onDeleteQuestion: (q: Question) => void;
  onUpdateFrq?: (prompt: FrqPrompt) => void;
  onAddFrq?: (prompt: FrqPrompt) => void;
  onOpenFullFrqEditor?: (prompt: FrqPrompt) => void;
  onDeleteFrq?: (prompt: FrqPrompt) => void;
  onUndoLast?: () => void;
  canUndo?: boolean;
  onExportCsv: (rows: Question[]) => void;
  onExportFrqCsv?: (rows: FrqPrompt[]) => void;
  onClose?: () => void;
}

type SortKey = 'id' | 'chapter' | 'topic' | 'stage' | 'page';
type OptionalColumn = 'options' | 'explanation' | 'keywords' | 'page' | 'stage';

interface ColumnDef {
  key: string;
  label: string;
  width: number;
  editable: boolean;
  kind: 'text' | 'answer' | 'number' | 'stage' | 'id';
  optionIndex?: number;
  sortKey?: SortKey;
}

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

function colIndexToLetter(idx: number): string {
  let n = idx;
  let out = '';
  do {
    out = LETTERS[n % 26] + out;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return out;
}

function serializeRubricClaims(claims: FrqRubricClaim[]): string {
  return claims
    .map((c) => (c.weight !== 1 ? `${c.label} (${c.weight})` : c.label))
    .join(' | ');
}

function parseRubricClaims(raw: string, baseConceptId: string): FrqRubricClaim[] {
  const parts = raw
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.map((part, idx) => {
    const match = part.match(/^(.*?)\s*\((\d+(?:\.\d+)?)\)\s*$/);
    if (match) {
      return {
        id: `c${idx + 1}`,
        label: match[1].trim(),
        weight: Math.max(0.5, Number(match[2]) || 1),
        conceptId: baseConceptId,
      };
    }
    return {
      id: `c${idx + 1}`,
      label: part,
      weight: 1,
      conceptId: baseConceptId,
    };
  });
}

function getMcqCellValue(q: Question, col: ColumnDef, effectiveConfig: StrictnessConfig): string {
  if (col.key === 'id') return q.id;
  if (col.key === 'chapter') return q.chapter || '';
  if (col.key === 'topic') return q.topic || '';
  if (col.key === 'question') return q.question || '';
  if (col.key === 'answer') return String(q.answer ?? 0);
  if (col.key === 'explanation') return q.explanation || '';
  if (col.key === 'keywords') return (q.keywords || []).join(', ');
  if (col.key === 'page') return q.citation?.pageNum ? String(q.citation.pageNum) : '';
  if (col.key === 'stage') return getStageLabel(getEffectiveStage(q.progress, effectiveConfig));
  if (typeof col.optionIndex === 'number') return q.options[col.optionIndex] ?? '';
  return '';
}

function getFrqCellValue(f: FrqPrompt, col: ColumnDef): string {
  if (col.key === 'id') return f.id;
  if (col.key === 'chapter') return f.chapter || '';
  if (col.key === 'topic') return f.topic || '';
  if (col.key === 'prompt') return f.prompt || '';
  if (col.key === 'sampleAnswer') return f.sampleAnswer || '';
  if (col.key === 'rubric') return serializeRubricClaims(f.rubricClaims || []);
  if (col.key === 'points') {
    const total = (f.rubricClaims || []).reduce((s, c) => s + (c.weight || 1), 0);
    return Number.isInteger(total) ? String(total) : total.toFixed(1);
  }
  if (col.key === 'page') return f.citation?.pageNum ? String(f.citation.pageNum) : '';
  return '';
}

function getDisplayValue(
  entity: SpreadsheetEntity,
  row: Question | FrqPrompt,
  col: ColumnDef,
  effectiveConfig: StrictnessConfig
): string {
  if (entity === 'frq') {
    return getFrqCellValue(row as FrqPrompt, col);
  }
  const q = row as Question;
  if (col.key === 'answer') {
    const idx = q.answer ?? 0;
    const letter = LETTERS[idx] || String(idx + 1);
    const optText = q.options[idx] ? ` — ${q.options[idx]}` : '';
    return `${letter}${optText}`;
  }
  return getMcqCellValue(q, col, effectiveConfig);
}

export function QuestionSpreadsheet({
  initialEntity = 'mcq',
  questions,
  frqPrompts = [],
  allChapters,
  effectiveConfig,
  selectedIds,
  onToggleSelect,
  onSelectAll,
  onUpdateQuestion,
  onAddQuestion,
  onDuplicateQuestions,
  onDeleteSelected,
  onOpenFullEditor,
  onDeleteQuestion,
  onUpdateFrq,
  onAddFrq,
  onOpenFullFrqEditor,
  onDeleteFrq,
  onUndoLast,
  canUndo = false,
  onExportCsv,
  onExportFrqCsv,
  onClose,
}: QuestionSpreadsheetProps) {
  const [entity, setEntity] = useState<SpreadsheetEntity>(initialEntity);
  const [sortKey, setSortKey] = useState<SortKey>('chapter');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [sheetSearch, setSheetSearch] = useState('');
  const [sheetChapter, setSheetChapter] = useState('all');
  const [showColumnsMenu, setShowColumnsMenu] = useState(false);
  const [visibleCols, setVisibleCols] = useState<Record<OptionalColumn, boolean>>({
    options: true,
    explanation: true,
    keywords: false,
    page: true,
    stage: true,
  });

  // 2D active cell navigation & inline edit state
  const [activeCell, setActiveCell] = useState<{ row: number; col: number }>({ row: 0, col: 1 });
  const [isEditingCell, setIsEditingCell] = useState(false);
  const [editDraft, setEditDraft] = useState('');

  const gridRef = useRef<HTMLDivElement>(null);
  const inlineInputRef = useRef<HTMLInputElement>(null);
  const formulaRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const availableChapters = useMemo(() => {
    const set = new Set<string>(allChapters);
    for (const f of frqPrompts) set.add(f.chapter || 'Unsorted');
    return Array.from(set).sort();
  }, [allChapters, frqPrompts]);

  // Option columns (minimum 4 so A-D always align)
  const maxOptions = useMemo(() => {
    let max = 4;
    for (const q of questions) {
      if (q.options.length > max) max = q.options.length;
    }
    return Math.min(max, 8);
  }, [questions]);

  const columns = useMemo<ColumnDef[]>(() => {
    if (entity === 'frq') {
      return [
        { key: 'id', label: 'ID', width: 112, editable: false, kind: 'id', sortKey: 'id' },
        { key: 'chapter', label: 'Chapter', width: 165, editable: Boolean(onUpdateFrq), kind: 'text', sortKey: 'chapter' },
        { key: 'topic', label: 'Topic', width: 165, editable: Boolean(onUpdateFrq), kind: 'text', sortKey: 'topic' },
        { key: 'prompt', label: 'FRQ Prompt', width: 340, editable: Boolean(onUpdateFrq), kind: 'text' },
        { key: 'sampleAnswer', label: 'Sample answer', width: 300, editable: Boolean(onUpdateFrq), kind: 'text' },
        { key: 'rubric', label: 'Rubric claims ( | separated )', width: 290, editable: Boolean(onUpdateFrq), kind: 'text' },
        { key: 'points', label: 'Pts', width: 68, editable: false, kind: 'number' },
        { key: 'page', label: 'Page', width: 78, editable: Boolean(onUpdateFrq), kind: 'number', sortKey: 'page' },
      ];
    }

    const cols: ColumnDef[] = [
      { key: 'id', label: 'ID', width: 112, editable: false, kind: 'id', sortKey: 'id' },
      { key: 'chapter', label: 'Chapter', width: 165, editable: true, kind: 'text', sortKey: 'chapter' },
      { key: 'topic', label: 'Topic', width: 165, editable: true, kind: 'text', sortKey: 'topic' },
      { key: 'question', label: 'Question prompt', width: 320, editable: true, kind: 'text' },
    ];
    if (visibleCols.options) {
      for (let i = 0; i < maxOptions; i += 1) {
        cols.push({
          key: `opt_${i}`,
          label: `Option ${LETTERS[i] || i + 1}`,
          width: 210,
          editable: true,
          kind: 'text',
          optionIndex: i,
        });
      }
    }
    cols.push({ key: 'answer', label: 'Answer', width: 130, editable: true, kind: 'answer' });
    if (visibleCols.explanation) {
      cols.push({ key: 'explanation', label: 'Explanation', width: 290, editable: true, kind: 'text' });
    }
    if (visibleCols.keywords) {
      cols.push({ key: 'keywords', label: 'Keywords', width: 190, editable: true, kind: 'text' });
    }
    if (visibleCols.page) {
      cols.push({ key: 'page', label: 'Page', width: 78, editable: true, kind: 'number', sortKey: 'page' });
    }
    if (visibleCols.stage) {
      cols.push({ key: 'stage', label: 'Stage', width: 118, editable: false, kind: 'stage', sortKey: 'stage' });
    }
    return cols;
  }, [entity, visibleCols, maxOptions, onUpdateFrq]);

  const filteredMcqs = useMemo(() => {
    const q = sheetSearch.trim().toLowerCase();
    const list = questions.filter((item) => {
      if (sheetChapter !== 'all' && (item.chapter || 'Unsorted') !== sheetChapter) return false;
      if (!q) return true;
      return (
        item.id.toLowerCase().includes(q) ||
        (item.chapter || '').toLowerCase().includes(q) ||
        (item.topic || '').toLowerCase().includes(q) ||
        (item.question || '').toLowerCase().includes(q) ||
        item.options.some((opt) => opt.toLowerCase().includes(q)) ||
        (item.explanation || '').toLowerCase().includes(q) ||
        (item.keywords || []).some((kw) => kw.toLowerCase().includes(q))
      );
    });
    const dir = sortDir === 'asc' ? 1 : -1;
    return list.sort((a, b) => {
      if (sortKey === 'id') return a.id.localeCompare(b.id) * dir;
      if (sortKey === 'chapter') {
        const cmp = (a.chapter || '').localeCompare(b.chapter || '');
        return (cmp !== 0 ? cmp : (a.topic || '').localeCompare(b.topic || '')) * dir;
      }
      if (sortKey === 'topic') return (a.topic || '').localeCompare(b.topic || '') * dir;
      if (sortKey === 'page') {
        const pa = a.citation?.pageNum ?? Number.POSITIVE_INFINITY;
        const pb = b.citation?.pageNum ?? Number.POSITIVE_INFINITY;
        return (pa - pb) * dir;
      }
      const sa = getEffectiveStage(a.progress, effectiveConfig);
      const sb = getEffectiveStage(b.progress, effectiveConfig);
      return sa.localeCompare(sb) * dir;
    });
  }, [questions, sheetSearch, sheetChapter, sortKey, sortDir, effectiveConfig]);

  const filteredFrqs = useMemo(() => {
    const q = sheetSearch.trim().toLowerCase();
    const list = frqPrompts.filter((item) => {
      if (sheetChapter !== 'all' && (item.chapter || 'Unsorted') !== sheetChapter) return false;
      if (!q) return true;
      return (
        item.id.toLowerCase().includes(q) ||
        (item.chapter || '').toLowerCase().includes(q) ||
        (item.topic || '').toLowerCase().includes(q) ||
        (item.prompt || '').toLowerCase().includes(q) ||
        (item.sampleAnswer || '').toLowerCase().includes(q) ||
        (item.rubricClaims || []).some((c) => c.label.toLowerCase().includes(q))
      );
    });
    const dir = sortDir === 'asc' ? 1 : -1;
    return list.sort((a, b) => {
      if (sortKey === 'id') return a.id.localeCompare(b.id) * dir;
      if (sortKey === 'chapter') {
        const cmp = (a.chapter || '').localeCompare(b.chapter || '');
        return (cmp !== 0 ? cmp : (a.topic || '').localeCompare(b.topic || '')) * dir;
      }
      if (sortKey === 'topic') return (a.topic || '').localeCompare(b.topic || '') * dir;
      if (sortKey === 'page') {
        const pa = a.citation?.pageNum ?? Number.POSITIVE_INFINITY;
        const pb = b.citation?.pageNum ?? Number.POSITIVE_INFINITY;
        return (pa - pb) * dir;
      }
      return a.id.localeCompare(b.id) * dir;
    });
  }, [frqPrompts, sheetSearch, sheetChapter, sortKey, sortDir]);

  const rows: Array<Question | FrqPrompt> = entity === 'mcq' ? filteredMcqs : filteredFrqs;
  const totalCount = entity === 'mcq' ? questions.length : frqPrompts.length;

  const safeRow = rows.length > 0 ? Math.min(Math.max(0, activeCell.row), rows.length - 1) : 0;
  const safeCol = columns.length > 0 ? Math.min(Math.max(0, activeCell.col), columns.length - 1) : 0;
  const activeRow = rows[safeRow] || null;
  const activeColDef = columns[safeCol] || columns[0];
  const activeCellRef = `${colIndexToLetter(safeCol)}${safeRow + 1}`;

  const switchEntity = (next: SpreadsheetEntity) => {
    setEntity(next);
    setIsEditingCell(false);
    setShowColumnsMenu(false);
    setActiveCell({ row: 0, col: 1 });
    if (next === 'frq' && sortKey === 'stage') setSortKey('chapter');
  };

  const commitCellValue = useCallback(
    (targetRow: Question | FrqPrompt, col: ColumnDef, rawValue: string) => {
      if (!col.editable) return;

      if (entity === 'frq') {
        if (!onUpdateFrq) return;
        const f = targetRow as FrqPrompt;
        const now = new Date().toISOString();
        if (col.key === 'chapter') {
          onUpdateFrq({ ...f, chapter: rawValue.trim() || 'Unsorted', updatedAt: now });
          return;
        }
        if (col.key === 'topic') {
          onUpdateFrq({ ...f, topic: rawValue.trim() || 'Synthesis', updatedAt: now });
          return;
        }
        if (col.key === 'prompt') {
          onUpdateFrq({ ...f, prompt: rawValue, updatedAt: now });
          return;
        }
        if (col.key === 'sampleAnswer') {
          onUpdateFrq({ ...f, sampleAnswer: rawValue, updatedAt: now });
          return;
        }
        if (col.key === 'rubric') {
          const parsed = parseRubricClaims(rawValue, f.conceptId || `${f.chapter}:${f.topic}`);
          if (parsed.length > 0) {
            onUpdateFrq({ ...f, rubricClaims: parsed, updatedAt: now });
          }
          return;
        }
        if (col.key === 'page') {
          const parsed = parseInt(rawValue.trim(), 10);
          const nextCite =
            rawValue.trim() === '' || Number.isNaN(parsed)
              ? f.citation
                ? { ...f.citation, pageNum: undefined }
                : undefined
              : { ...(f.citation || { chapter: f.chapter }), pageNum: parsed };
          onUpdateFrq({ ...f, citation: nextCite, updatedAt: now });
        }
        return;
      }

      const q = targetRow as Question;
      if (col.key === 'chapter') {
        const next = rawValue.trim() || 'Unsorted';
        if (next !== q.chapter) onUpdateQuestion(q.id, { chapter: next });
        return;
      }
      if (col.key === 'topic') {
        const next = rawValue.trim() || 'General';
        if (next !== q.topic) onUpdateQuestion(q.id, { topic: next });
        return;
      }
      if (col.key === 'question') {
        if (rawValue !== q.question) onUpdateQuestion(q.id, { question: rawValue });
        return;
      }
      if (typeof col.optionIndex === 'number') {
        const nextOpts = [...q.options];
        while (nextOpts.length <= col.optionIndex) nextOpts.push('');
        nextOpts[col.optionIndex] = rawValue;
        onUpdateQuestion(q.id, { options: nextOpts });
        return;
      }
      if (col.key === 'answer') {
        const idx = Math.max(0, Math.min(Math.max(0, q.options.length - 1), Number(rawValue) || 0));
        if (idx !== q.answer) onUpdateQuestion(q.id, { answer: idx });
        return;
      }
      if (col.key === 'explanation') {
        if (rawValue !== (q.explanation || '')) onUpdateQuestion(q.id, { explanation: rawValue });
        return;
      }
      if (col.key === 'keywords') {
        const kws = rawValue
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        onUpdateQuestion(q.id, { keywords: kws });
        return;
      }
      if (col.key === 'page') {
        const parsed = parseInt(rawValue.trim(), 10);
        const nextCite =
          rawValue.trim() === '' || Number.isNaN(parsed)
            ? q.citation
              ? { ...q.citation, pageNum: undefined }
              : undefined
            : { ...(q.citation || { chapter: q.chapter }), pageNum: parsed };
        onUpdateQuestion(q.id, { citation: nextCite });
      }
    },
    [entity, onUpdateQuestion, onUpdateFrq]
  );

  const getRawValue = useCallback(
    (row: Question | FrqPrompt, col: ColumnDef): string =>
      entity === 'frq'
        ? getFrqCellValue(row as FrqPrompt, col)
        : getMcqCellValue(row as Question, col, effectiveConfig),
    [entity, effectiveConfig]
  );

  const startInlineEdit = useCallback(
    (rowIdx: number, colIdx: number, seedChar?: string) => {
      const r = rows[rowIdx];
      const def = columns[colIdx];
      if (!r || !def || !def.editable) return;
      setActiveCell({ row: rowIdx, col: colIdx });
      setEditDraft(seedChar !== undefined ? seedChar : getRawValue(r, def));
      setIsEditingCell(true);
    },
    [rows, columns, getRawValue]
  );

  const moveSelection = useCallback(
    (nextRow: number, nextCol: number) => {
      if (rows.length === 0 || columns.length === 0) return;
      let r = nextRow;
      let c = nextCol;
      if (c >= columns.length) {
        c = 0;
        r = Math.min(rows.length - 1, r + 1);
      } else if (c < 0) {
        c = columns.length - 1;
        r = Math.max(0, r - 1);
      }
      r = Math.max(0, Math.min(rows.length - 1, r));
      c = Math.max(0, Math.min(columns.length - 1, c));
      setActiveCell({ row: r, col: c });
      window.requestAnimationFrame(() => {
        const el = gridRef.current?.querySelector<HTMLElement>(`[data-cell="${r}:${c}"]`);
        el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      });
    },
    [rows.length, columns.length]
  );

  useEffect(() => {
    if (isEditingCell && inlineInputRef.current) {
      inlineInputRef.current.focus();
      if (editDraft.length > 0 && activeColDef?.kind !== 'answer') {
        inlineInputRef.current.setSelectionRange(editDraft.length, editDraft.length);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEditingCell]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inToolbarInput =
        target &&
        (target.dataset?.sheetRole === 'search' ||
          target.dataset?.sheetRole === 'formula' ||
          target.dataset?.sheetRole === 'inline');

      if (e.key === 'Escape') {
        if (showColumnsMenu) {
          e.stopPropagation();
          setShowColumnsMenu(false);
          return;
        }
        if (isEditingCell) {
          e.stopPropagation();
          setIsEditingCell(false);
          gridRef.current?.focus();
          return;
        }
        if (inToolbarInput) {
          e.stopPropagation();
          target.blur();
          gridRef.current?.focus();
          return;
        }
        if (onClose) {
          e.stopPropagation();
          onClose();
        }
        return;
      }

      if (
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === 'z' &&
        !inToolbarInput &&
        entity === 'mcq' &&
        onUndoLast &&
        canUndo
      ) {
        e.preventDefault();
        onUndoLast();
        return;
      }

      if (inToolbarInput || isEditingCell) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        moveSelection(safeRow + 1, safeCol);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        moveSelection(safeRow - 1, safeCol);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        moveSelection(safeRow, safeCol + 1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        moveSelection(safeRow, safeCol - 1);
      } else if (e.key === 'Tab') {
        e.preventDefault();
        moveSelection(safeRow, safeCol + (e.shiftKey ? -1 : 1));
      } else if (e.key === 'Enter' || e.key === 'F2') {
        e.preventDefault();
        if (activeColDef?.editable) {
          startInlineEdit(safeRow, safeCol);
        } else {
          moveSelection(safeRow + 1, safeCol);
        }
      } else if (
        e.key.length === 1 &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        activeColDef?.editable &&
        activeColDef.kind !== 'answer' &&
        target?.tagName !== 'BUTTON' &&
        target?.tagName !== 'SELECT'
      ) {
        e.preventDefault();
        startInlineEdit(safeRow, safeCol, e.key);
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [
    isEditingCell,
    showColumnsMenu,
    safeRow,
    safeCol,
    activeColDef,
    entity,
    moveSelection,
    startInlineEdit,
    onClose,
    onUndoLast,
    canUndo,
  ]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  const handleAddRow = () => {
    const ch = sheetChapter !== 'all' ? sheetChapter : availableChapters[0] || 'Unsorted';
    if (entity === 'frq') {
      if (!onAddFrq) return;
      const newFrq: FrqPrompt = {
        id: `frq-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        conceptId: `${ch}:synthesis`.toLowerCase().replace(/\s+/g, '-'),
        chapter: ch,
        topic: 'Synthesis',
        prompt: 'New free-response prompt',
        rubricClaims: [{ id: 'c1', label: 'Key rubric claim', weight: 1, conceptId: `${ch}:synthesis`.toLowerCase().replace(/\s+/g, '-') }],
        sampleAnswer: '',
        attempts: [],
        updatedAt: new Date().toISOString(),
      };
      onAddFrq(newFrq);
      window.setTimeout(() => {
        setActiveCell({ row: 0, col: 3 });
        gridRef.current?.focus();
      }, 30);
      return;
    }

    const newQ: Question = {
      id: `q-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      chapter: ch,
      topic: 'General',
      question: 'New question prompt',
      options: ['Option A', 'Option B', 'Option C', 'Option D'],
      answer: 0,
      explanation: '',
      keywords: [],
      variants: [],
      progress: createInitialProgress(),
      updatedAt: new Date().toISOString(),
    };
    onAddQuestion(newQ);
    window.setTimeout(() => {
      setActiveCell({ row: 0, col: 3 });
      gridRef.current?.focus();
    }, 30);
  };

  const handleExportActiveCsv = () => {
    if (entity === 'mcq') {
      onExportCsv(filteredMcqs);
      return;
    }
    if (onExportFrqCsv) {
      onExportFrqCsv(filteredFrqs);
      return;
    }
    const headers = ['ID', 'Chapter', 'Topic', 'Prompt', 'Sample answer', 'Rubric claims', 'Page'];
    const escape = (v: string | number | undefined) => {
      const s = v === undefined || v === null ? '' : String(v);
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [
      headers.map(escape).join(','),
      ...filteredFrqs.map((f) =>
        [
          f.id,
          f.chapter,
          f.topic,
          f.prompt,
          f.sampleAnswer,
          serializeRubricClaims(f.rubricClaims || []),
          f.citation?.pageNum ?? '',
        ]
          .map(escape)
          .join(',')
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'osmosis-frq-prompts.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const allVisibleSelected =
    entity === 'mcq' &&
    filteredMcqs.length > 0 &&
    filteredMcqs.every((q) => selectedIds.has(q.id));

  const handleToggleAllVisible = () => {
    if (allVisibleSelected) onSelectAll([]);
    else onSelectAll(filteredMcqs.map((q) => q.id));
  };

  const stickyColWidth = entity === 'mcq' ? 114 : 92;
  const totalTableWidth = stickyColWidth + columns.reduce((sum, c) => sum + c.width, 0);

  return (
    <Portal>
      <div
        className="fixed inset-0 flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]"
        style={{ zIndex: Z_MODAL - 10 }}
        role="region"
        aria-label="Question Bank Spreadsheet"
      >
        {/* Top chrome toolbar */}
        <header className="glass-chrome flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--glass-line)] px-4 py-2 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="btn-glass inline-flex h-8 items-center gap-1.5 px-2.5 text-xs font-medium shrink-0"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back
              </button>
            )}

            {/* MCQ | FRQ entity switcher */}
            <div className="tactile-track inline-flex h-8 items-center gap-0.5 p-0.5 shrink-0">
              <button
                type="button"
                aria-pressed={entity === 'mcq'}
                onClick={() => switchEntity('mcq')}
                className={`h-full px-2.5 text-xs font-medium whitespace-nowrap ${
                  entity === 'mcq'
                    ? 'tactile-thumb-accent'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                MCQ <span className="ml-1 font-mono text-[10px] opacity-80">{questions.length}</span>
              </button>
              <button
                type="button"
                aria-pressed={entity === 'frq'}
                onClick={() => switchEntity('frq')}
                className={`h-full px-2.5 text-xs font-medium whitespace-nowrap ${
                  entity === 'frq'
                    ? 'tactile-thumb-accent'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                FRQ <span className="ml-1 font-mono text-[10px] opacity-80">{frqPrompts.length}</span>
              </button>
            </div>

            <span className="hidden lg:inline font-mono text-[11px] tabular-nums text-[var(--text-muted)] shrink-0">
              {rows.length} / {totalCount} rows
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="search"
                data-sheet-role="search"
                value={sheetSearch}
                onChange={(e) => {
                  setSheetSearch(e.target.value);
                  setActiveCell({ row: 0, col: safeCol });
                }}
                placeholder="Filter rows…"
                className="glass-input h-8 w-36 pl-8 pr-2.5 text-xs sm:w-44"
              />
            </div>

            <select
              value={sheetChapter}
              onChange={(e) => {
                setSheetChapter(e.target.value);
                setActiveCell({ row: 0, col: safeCol });
              }}
              aria-label="Filter spreadsheet chapter"
              className="glass-input h-8 px-2 text-xs max-w-[150px]"
            >
              <option value="all">All chapters</option>
              {availableChapters.map((ch) => (
                <option key={ch} value={ch}>
                  {ch}
                </option>
              ))}
            </select>

            {(entity === 'mcq' || Boolean(onAddFrq)) && (
              <button
                type="button"
                onClick={handleAddRow}
                className="btn-primary inline-flex h-8 items-center gap-1.5 px-3 text-xs font-medium whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                {entity === 'frq' ? 'Add FRQ' : 'Add row'}
              </button>
            )}

            {entity === 'mcq' && selectedIds.size > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => onDuplicateQuestions(Array.from(selectedIds))}
                  className="btn-glass inline-flex h-8 items-center gap-1.5 px-2.5 text-xs font-medium whitespace-nowrap"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Duplicate ({selectedIds.size})
                </button>
                {onDeleteSelected && (
                  <button
                    type="button"
                    onClick={onDeleteSelected}
                    className="btn-glass inline-flex h-8 items-center gap-1.5 px-2.5 text-xs font-medium text-[var(--wrong)] whitespace-nowrap"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete ({selectedIds.size})
                  </button>
                )}
              </>
            )}

            {entity === 'mcq' && onUndoLast && (
              <button
                type="button"
                disabled={!canUndo}
                onClick={onUndoLast}
                className="btn-glass inline-flex h-8 items-center gap-1 px-2.5 text-xs font-medium text-[var(--text-secondary)] disabled:opacity-40 whitespace-nowrap"
                title="Undo last edit (Ctrl/Cmd+Z)"
              >
                <Undo2 className="h-3.5 w-3.5" />
                Undo
              </button>
            )}

            {entity === 'mcq' && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowColumnsMenu((v) => !v)}
                  className="btn-glass inline-flex h-8 items-center gap-1.5 px-2.5 text-xs font-medium text-[var(--text-secondary)] whitespace-nowrap"
                >
                  <Columns3 className="h-3.5 w-3.5" />
                  Columns
                </button>
                {showColumnsMenu && (
                  <div className="glass-overlay absolute right-0 top-9 z-40 w-44 p-2 space-y-1 text-xs">
                    {(
                      [
                        ['options', 'Options A–D+'],
                        ['explanation', 'Explanation'],
                        ['keywords', 'Keywords'],
                        ['page', 'Page'],
                        ['stage', 'Stage'],
                      ] as Array<[OptionalColumn, string]>
                    ).map(([key, label]) => (
                      <label
                        key={key}
                        className="flex cursor-pointer items-center gap-2 px-2 py-1.5 hover:bg-[var(--bg-subtle)]"
                      >
                        <input
                          type="checkbox"
                          checked={visibleCols[key]}
                          onChange={() =>
                            setVisibleCols((prev) => ({ ...prev, [key]: !prev[key] }))
                          }
                          className="h-3.5 w-3.5 accent-[var(--accent)]"
                        />
                        <span>{label}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={handleExportActiveCsv}
              className="btn-glass inline-flex h-8 items-center gap-1.5 px-2.5 text-xs font-medium text-[var(--text-secondary)] whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              CSV
            </button>

            {onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close spreadsheet"
                className="inline-flex h-8 w-8 items-center justify-center text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </header>

        {/* Compact single-line Excel-style fx Formula Bar */}
        <div className="flex h-10 items-center gap-2 border-b border-[var(--glass-line)] bg-[var(--bg-surface)] px-3 shrink-0">
          <div
            className="flex h-7 w-14 shrink-0 items-center justify-center border border-[var(--border-strong)] bg-[var(--bg-elevated)] font-mono text-[11px] font-semibold tabular-nums text-[var(--accent-text)]"
            title={activeRow ? activeColDef.label : 'No active cell'}
          >
            {activeRow ? activeCellRef : '—'}
          </div>
          <span className="font-mono text-[11px] italic text-[var(--text-muted)] shrink-0 select-none">
            fx
          </span>

          {activeRow && entity === 'mcq' && activeColDef.kind === 'answer' ? (
            <select
              data-sheet-role="formula"
              value={(activeRow as Question).answer}
              onChange={(e) => commitCellValue(activeRow, activeColDef, e.target.value)}
              className="glass-input h-7 flex-1 min-w-0 px-2 text-xs font-medium"
            >
              {(activeRow as Question).options.map((opt, idx) => (
                <option key={idx} value={idx}>
                  {LETTERS[idx] || idx + 1} — {opt || '(empty option)'}
                </option>
              ))}
            </select>
          ) : (
            <input
              ref={formulaRef}
              data-sheet-role="formula"
              type={activeColDef?.kind === 'number' ? 'number' : 'text'}
              disabled={!activeRow || !activeColDef.editable}
              value={
                activeRow
                  ? isEditingCell
                    ? editDraft
                    : getRawValue(activeRow, activeColDef)
                  : ''
              }
              onChange={(e) => {
                if (!activeRow) return;
                if (isEditingCell) setEditDraft(e.target.value);
                commitCellValue(activeRow, activeColDef, e.target.value);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Tab') {
                  e.preventDefault();
                  moveSelection(safeRow, safeCol + (e.shiftKey ? -1 : 1));
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  moveSelection(safeRow + 1, safeCol);
                }
              }}
              placeholder={
                activeRow
                  ? activeColDef.editable
                    ? `${activeColDef.label}…`
                    : `${activeColDef.label} (read-only)`
                  : 'No cell selected'
              }
              className="glass-input h-7 flex-1 min-w-0 px-2.5 text-xs disabled:opacity-60"
            />
          )}

          {activeRow && (
            <button
              type="button"
              onClick={() => {
                if (entity === 'mcq') onOpenFullEditor(activeRow as Question);
                else if (onOpenFullFrqEditor) onOpenFullFrqEditor(activeRow as FrqPrompt);
              }}
              className="btn-glass inline-flex h-7 shrink-0 items-center gap-1 px-2 text-[11px] font-medium text-[var(--text-secondary)] whitespace-nowrap"
              title="Open full editor"
            >
              <Maximize2 className="h-3 w-3" />
              <span className="hidden sm:inline">Expand</span>
            </button>
          )}
        </div>

        {/* Scrollable Spreadsheet Grid */}
        <div
          ref={gridRef}
          tabIndex={0}
          className="smooth-scroll flex-1 overflow-auto bg-[var(--bg-canvas)] outline-none"
        >
          {rows.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center p-12 text-center space-y-3">
              <p className="text-sm font-medium text-[var(--text-primary)]">
                {entity === 'frq'
                  ? 'No FRQ prompts match the current filter.'
                  : 'No questions match the current filter.'}
              </p>
              {(entity === 'mcq' || Boolean(onAddFrq)) && (
                <button
                  type="button"
                  onClick={handleAddRow}
                  className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {entity === 'frq' ? 'Add first FRQ' : 'Add first row'}
                </button>
              )}
            </div>
          ) : (
            <table
              className="border-collapse text-left text-xs table-fixed"
              style={{ width: `${totalTableWidth}px` }}
            >
              <thead className="sticky top-0 z-30 bg-[var(--bg-subtle)]">
                {/* Excel column letter row */}
                <tr>
                  <th
                    style={{ width: `${stickyColWidth}px` }}
                    className="sticky left-0 z-40 border-b border-r border-[var(--border-strong)] bg-[var(--bg-subtle)] px-2 py-1 text-center font-mono text-[10px] text-[var(--text-muted)]"
                  >
                    #
                  </th>
                  {columns.map((col, ci) => {
                    const activeCol = ci === safeCol;
                    return (
                      <th
                        key={`ltr-${col.key}`}
                        style={{
                          width: `${col.width}px`,
                          backgroundColor: activeCol
                            ? 'color-mix(in srgb, var(--accent) 16%, var(--bg-subtle))'
                            : 'var(--bg-subtle)',
                        }}
                        className={`border-b border-r border-[var(--border-base)] px-2 py-1 text-center font-mono text-[10px] font-semibold ${
                          activeCol
                            ? 'text-[var(--accent-text)] border-b-[var(--accent)]'
                            : 'text-[var(--text-muted)]'
                        }`}
                      >
                        {colIndexToLetter(ci)}
                      </th>
                    );
                  })}
                </tr>

                {/* Field label & sort header row */}
                <tr>
                  <th
                    style={{ width: `${stickyColWidth}px` }}
                    className="sticky left-0 z-40 border-b border-r border-[var(--border-strong)] bg-[var(--bg-subtle)] px-2 py-1.5"
                  >
                    <div className="flex items-center gap-2">
                      {entity === 'mcq' && (
                        <input
                          type="checkbox"
                          checked={allVisibleSelected}
                          onChange={handleToggleAllVisible}
                          aria-label="Select all visible rows"
                          className="h-3.5 w-3.5 accent-[var(--accent)]"
                        />
                      )}
                      <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                        Row
                      </span>
                    </div>
                  </th>
                  {columns.map((col, ci) => {
                    const activeCol = ci === safeCol;
                    const sorted = col.sortKey && sortKey === col.sortKey;
                    return (
                      <th
                        key={col.key}
                        style={{
                          width: `${col.width}px`,
                          backgroundColor: activeCol
                            ? 'color-mix(in srgb, var(--accent) 14%, var(--bg-subtle))'
                            : 'var(--bg-subtle)',
                        }}
                        className={`border-b border-r border-[var(--border-strong)] px-2.5 py-1.5 text-[11px] font-semibold ${
                          activeCol ? 'text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'
                        }`}
                      >
                        {col.sortKey ? (
                          <button
                            type="button"
                            onClick={() => toggleSort(col.sortKey!)}
                            className="flex w-full items-center justify-between gap-1 text-left hover:text-[var(--text-primary)]"
                          >
                            <span className="truncate">{col.label}</span>
                            {sorted &&
                              (sortDir === 'asc' ? (
                                <ArrowUp className="h-3 w-3 shrink-0" />
                              ) : (
                                <ArrowDown className="h-3 w-3 shrink-0" />
                              ))}
                          </button>
                        ) : (
                          <span className="truncate block">{col.label}</span>
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>

              <tbody>
                {rows.map((row, ri) => {
                  const isRowActive = ri === safeRow;
                  const isRowSelected = entity === 'mcq' && selectedIds.has(row.id);
                  const rowBg = isRowSelected
                    ? 'color-mix(in srgb, var(--accent) 10%, var(--bg-surface))'
                    : ri % 2 === 0
                    ? 'var(--bg-surface)'
                    : 'var(--bg-elevated)';
                  const stickyRowBg = isRowActive
                    ? 'color-mix(in srgb, var(--accent) 18%, var(--bg-subtle))'
                    : 'var(--bg-subtle)';

                  return (
                    <tr key={row.id} className="h-9" style={{ backgroundColor: rowBg }}>
                      {/* Fully opaque sticky row header — prevents scrolled cells showing through */}
                      <td
                        style={{ width: `${stickyColWidth}px`, backgroundColor: stickyRowBg }}
                        className={`sticky left-0 z-20 border-b border-r border-[var(--border-strong)] px-2 py-0 ${
                          isRowActive
                            ? 'text-[var(--accent-text)] font-semibold'
                            : 'text-[var(--text-muted)]'
                        }`}
                      >
                        <div className="flex h-9 items-center justify-between gap-1">
                          <div className="flex items-center gap-1.5">
                            {entity === 'mcq' && (
                              <input
                                type="checkbox"
                                checked={isRowSelected}
                                onChange={() => onToggleSelect(row.id)}
                                aria-label={`Select row ${ri + 1}`}
                                className="h-3.5 w-3.5 accent-[var(--accent)]"
                              />
                            )}
                            <span className="font-mono text-[11px] tabular-nums w-6">
                              {ri + 1}
                            </span>
                          </div>
                          <div className="flex items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => {
                                if (entity === 'mcq') onOpenFullEditor(row as Question);
                                else if (onOpenFullFrqEditor) onOpenFullFrqEditor(row as FrqPrompt);
                              }}
                              title="Open full editor"
                              aria-label={`Edit ${row.id}`}
                              className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                            >
                              <Maximize2 className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (entity === 'mcq') onDeleteQuestion(row as Question);
                                else if (onDeleteFrq) onDeleteFrq(row as FrqPrompt);
                              }}
                              title="Delete row"
                              aria-label={`Delete ${row.id}`}
                              className="p-1 text-[var(--text-muted)] hover:text-[var(--wrong)]"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      </td>

                      {/* Data cells */}
                      {columns.map((col, ci) => {
                        const isActive = ri === safeRow && ci === safeCol;
                        const isEditingThis = isActive && isEditingCell;
                        const displayVal = getDisplayValue(entity, row, col, effectiveConfig);

                        return (
                          <td
                            key={col.key}
                            data-cell={`${ri}:${ci}`}
                            onClick={() => {
                              if (isEditingCell && !isActive) {
                                const prevRow = rows[safeRow];
                                const prevCol = columns[safeCol];
                                if (prevRow && prevCol) commitCellValue(prevRow, prevCol, editDraft);
                                setIsEditingCell(false);
                              }
                              setActiveCell({ row: ri, col: ci });
                            }}
                            onDoubleClick={() => {
                              if (col.editable) startInlineEdit(ri, ci);
                            }}
                            className={`relative h-9 border-b border-r border-[var(--border-hairline)] p-0 align-middle cursor-cell select-none ${
                              isActive
                                ? 'outline outline-2 -outline-offset-2 outline-[var(--accent)] bg-[var(--bg-elevated)] z-10'
                                : 'z-0 hover:bg-[var(--bg-hover)]/45'
                            }`}
                          >
                            {isEditingThis ? (
                              entity === 'mcq' && col.kind === 'answer' ? (
                                <select
                                  data-sheet-role="inline"
                                  autoFocus
                                  value={editDraft}
                                  onChange={(e) => {
                                    setEditDraft(e.target.value);
                                    commitCellValue(row, col, e.target.value);
                                    setIsEditingCell(false);
                                    gridRef.current?.focus();
                                  }}
                                  onBlur={() => setIsEditingCell(false)}
                                  className="h-full w-full bg-[var(--bg-elevated)] px-2 text-xs text-[var(--text-primary)] outline-none"
                                >
                                  {(row as Question).options.map((opt, idx) => (
                                    <option key={idx} value={idx}>
                                      {LETTERS[idx] || idx + 1} — {opt || '(empty)'}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <input
                                  ref={inlineInputRef}
                                  data-sheet-role="inline"
                                  type={col.kind === 'number' ? 'number' : 'text'}
                                  value={editDraft}
                                  onChange={(e) => setEditDraft(e.target.value)}
                                  onBlur={() => {
                                    commitCellValue(row, col, editDraft);
                                    setIsEditingCell(false);
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      commitCellValue(row, col, editDraft);
                                      setIsEditingCell(false);
                                      moveSelection(ri + 1, ci);
                                      gridRef.current?.focus();
                                    } else if (e.key === 'Tab') {
                                      e.preventDefault();
                                      commitCellValue(row, col, editDraft);
                                      setIsEditingCell(false);
                                      moveSelection(ri, ci + (e.shiftKey ? -1 : 1));
                                      gridRef.current?.focus();
                                    } else if (e.key === 'Escape') {
                                      e.preventDefault();
                                      setIsEditingCell(false);
                                      gridRef.current?.focus();
                                    }
                                  }}
                                  className="h-full w-full bg-[var(--bg-elevated)] px-2.5 text-xs text-[var(--text-primary)] outline-none"
                                />
                              )
                            ) : (
                              <div
                                className={`flex h-9 items-center px-2.5 truncate ${
                                  col.kind === 'id' || col.kind === 'number'
                                    ? 'font-mono text-[11px] tabular-nums text-[var(--text-muted)]'
                                    : col.kind === 'stage'
                                    ? 'font-mono text-[11px] text-[var(--text-secondary)]'
                                    : col.kind === 'answer'
                                    ? 'font-mono text-[11px] font-medium text-[var(--accent-text)]'
                                    : 'text-[var(--text-primary)]'
                                }`}
                              >
                                {displayVal || (
                                  <span className="text-[var(--text-muted)]/45">—</span>
                                )}
                              </div>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </Portal>
  );
}
