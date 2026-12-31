import React, { useEffect, useMemo, useRef, useState } from 'react';
import { LiquidSegmented } from './ui/LiquidControls';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileJson,
  FileText,
  Flag,
  List,
  Pencil,
  Play,
  Plus,
  Search,
  Share2,
  Sparkles,
  Table2,
  Trash2,
  Upload,
} from 'lucide-react';
import { QuestionSpreadsheet } from './QuestionSpreadsheet';
import { DOCK_ACTION_EVENT } from './MobileDock';
import type {
  FrqPrompt,
  FrqRubricClaim,
  KeyPointCard,
  Question,
  QuestionVariant,
  ScopeImportance,
} from '../core/types';
import {
  createInitialProgress,
  FLASHCARD_AUTHORING_SCHEMA,
  QUESTION_AUTHORING_SCHEMA,
} from '../core/seed';
import {
  validateCardImport,
  validateFrqImport,
  validateQuestionImport,
} from '../core/validators';
import { FRQ_PROMPT_GUIDE_MD, MCQ_PROMPT_GUIDE_MD } from '../core/promptGuides';
import { api } from '../core/storage';
import {
  getEffectiveStage,
  getEnabledModes,
  getStageLabel,
  overrideKey,
  resolveEffectiveConfig,
  SCOPE_IMPORTANCE_LABELS,
  topicCompositeKey,
} from '../core/engine';
import { useOsmosis } from '../context/OsmosisContext';
import { useToast } from './ui/ToastProvider';
import { Modal } from './ui/Modal';
import { ConfirmDialog } from './ui/ConfirmDialog';

type BankTab = 'mcq' | 'frq' | 'cards';
type DuplicateStrategy = 'skip' | 'update' | 'replace';
type AddModalStep = 'choose' | 'json';

function makeEmptyFrq(defaultChapter = '', defaultTopic = ''): FrqPrompt {
  const ch = defaultChapter || 'General';
  const tp = defaultTopic || 'Synthesis';
  const conceptId = `${ch}:${tp}`.toLowerCase().replace(/\s+/g, '-');
  return {
    id: `frq-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    conceptId,
    chapter: defaultChapter,
    topic: defaultTopic,
    prompt: '',
    rubricClaims: [
      { id: 'c1', label: '', weight: 1, conceptId },
      { id: 'c2', label: '', weight: 1, conceptId },
      { id: 'c3', label: '', weight: 1, conceptId },
    ],
    sampleAnswer: '',
    attempts: [],
    updatedAt: new Date().toISOString(),
  };
}

export function LibraryView() {
  const {
    activeWorkspace,
    mutateActiveWorkspace,
    upsertFrqPrompt,
    deleteFrqPrompt,
    openShareModal,
    openPdfUpload,
    setScopeImportance,
    startRun,
    setView,
    user,
    openAuthModal,
  } = useOsmosis();
  const { pushToast } = useToast();

  const [tab, setTab] = useState<BankTab>(() => {
    const enabled = getEnabledModes(activeWorkspace.settings);
    try {
      const pending = window.sessionStorage.getItem('osmosis:libraryTab');
      if (pending === 'frq' || pending === 'mcq' || pending === 'cards') {
        window.sessionStorage.removeItem('osmosis:libraryTab');
        if (enabled.includes(pending)) return pending;
      }
    } catch {
      // ignore storage errors
    }
    return enabled[0] || 'mcq';
  });

  useEffect(() => {
    const enabled = getEnabledModes(activeWorkspace.settings);
    if (!enabled.includes(tab)) {
      setTab(enabled[0] || 'mcq');
      setChapterFilter('');
      setSelectedIds(new Set());
    }
  }, [activeWorkspace.id, activeWorkspace.settings, tab]);

  const [search, setSearch] = useState('');
  const [chapterFilter, setChapterFilter] = useState('');
  const [flaggedOnly, setFlaggedOnly] = useState(false);
  const [mcqViewMode, setMcqViewMode] = useState<'grouped' | 'spreadsheet'>('grouped');
  const [editUndoStack, setEditUndoStack] = useState<Array<{ id: string; prev: Question }>>([]);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());

  // Unified Add modal
  const [addOpen, setAddOpen] = useState(false);
  const [addStep, setAddStep] = useState<AddModalStep>('choose');
  const [addKind, setAddKind] = useState<BankTab>('mcq');
  const [copiedGuide, setCopiedGuide] = useState<BankTab | null>(null);

  // JSON import state (works for both MCQ & FRQ)
  const [importText, setImportText] = useState('');
  const [importStrategy, setImportStrategy] = useState<DuplicateStrategy>('update');
  const [importErrors, setImportErrors] = useState<string[]>([]);
  const [importDuplicates, setImportDuplicates] = useState<string[]>([]);
  const [pendingReplaceMcqs, setPendingReplaceMcqs] = useState<Question[] | null>(null);
  const [pendingReplaceFrqs, setPendingReplaceFrqs] = useState<FrqPrompt[] | null>(null);
  const [pendingReplaceCards, setPendingReplaceCards] = useState<KeyPointCard[] | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // MCQ editor modal
  const [editing, setEditing] = useState<Question | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [draftId, setDraftId] = useState('');
  const [draftChapter, setDraftChapter] = useState('');
  const [draftTopic, setDraftTopic] = useState('');
  const [draftKeywords, setDraftKeywords] = useState('');
  const [draftStem, setDraftStem] = useState('');
  const [draftOptions, setDraftOptions] = useState<string[]>(['', '', '', '']);
  const [draftAnswer, setDraftAnswer] = useState(0);
  const [draftExplanation, setDraftExplanation] = useState('');
  const [draftVariants, setDraftVariants] = useState<QuestionVariant[]>([]);
  const [draftCitePage, setDraftCitePage] = useState('');
  const [draftCiteFigure, setDraftCiteFigure] = useState('');
  const [draftCiteChapter, setDraftCiteChapter] = useState('');
  const [generatingVariants, setGeneratingVariants] = useState(false);

  // FRQ editor modal
  const [frqDraft, setFrqDraft] = useState<FrqPrompt | null>(null);
  const [frqDeleteTarget, setFrqDeleteTarget] = useState<FrqPrompt | null>(null);

  // Key-point card editor modal
  const [cardEditorOpen, setCardEditorOpen] = useState(false);
  const [editingCard, setEditingCard] = useState<KeyPointCard | null>(null);
  const [cardChapter, setCardChapter] = useState('');
  const [cardTopic, setCardTopic] = useState('');
  const [cardContent, setCardContent] = useState('');
  const [cardDeleteTarget, setCardDeleteTarget] = useState<KeyPointCard | null>(null);

  // Bulk selection (MCQs)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkChapter, setBulkChapter] = useState('');

  const [deleteTarget, setDeleteTarget] = useState<Question | null>(null);

  const effectiveConfig = useMemo(
    () => resolveEffectiveConfig(activeWorkspace.settings),
    [activeWorkspace.settings]
  );

  const allFrqs = activeWorkspace.frqPrompts || [];
  const allCards = activeWorkspace.cards || [];

  const chapters = useMemo(() => {
    const source =
      tab === 'mcq'
        ? activeWorkspace.questions.map((q) => q.chapter || 'Unsorted')
        : tab === 'frq'
        ? allFrqs.map((f) => f.chapter || 'Unsorted')
        : allCards.map((c) => c.chapter || 'Unsorted');
    return Array.from(new Set(source)).sort();
  }, [tab, activeWorkspace.questions, allFrqs, allCards]);

  const flaggedQuestionIds = useMemo(() => {
    const ids = new Set<string>();
    const ov = activeWorkspace.questionOverrides || {};
    for (const q of activeWorkspace.questions) {
      if (ov[overrideKey(q.id, -1)]?.flagged) {
        ids.add(q.id);
        continue;
      }
      if (q.variants.some((_, idx) => Boolean(ov[overrideKey(q.id, idx)]?.flagged))) {
        ids.add(q.id);
      }
    }
    return ids;
  }, [activeWorkspace.questionOverrides, activeWorkspace.questions]);

  // Filtered MCQs
  const filteredMcqs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeWorkspace.questions.filter((item) => {
      if (flaggedOnly && !flaggedQuestionIds.has(item.id)) return false;
      if (chapterFilter && (item.chapter || 'Unsorted') !== chapterFilter) return false;
      if (!q) return true;
      const variantText = (item.variants || [])
        .map((v) => `${v.question} ${v.options.join(' ')} ${v.explanation || ''}`)
        .join(' ');
      const haystack = `${item.id} ${item.chapter} ${item.topic} ${item.keywords.join(' ')} ${item.question} ${item.options.join(' ')} ${item.explanation} ${variantText}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [activeWorkspace.questions, chapterFilter, flaggedOnly, flaggedQuestionIds, search]);

  const groupedMcqs = useMemo(() => {
    const map = new Map<string, { chapter: string; topic: string; items: Question[] }>();
    for (const q of filteredMcqs) {
      const ch = q.chapter || 'Unsorted';
      const tp = q.topic || 'General';
      const k = topicCompositeKey(ch, tp);
      if (!map.has(k)) map.set(k, { chapter: ch, topic: tp, items: [] });
      map.get(k)!.items.push(q);
    }
    return Array.from(map.entries()).sort(
      (a, b) => a[1].chapter.localeCompare(b[1].chapter) || a[1].topic.localeCompare(b[1].topic)
    );
  }, [filteredMcqs]);

  // Filtered FRQs
  const filteredFrqs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allFrqs.filter((item) => {
      if (chapterFilter && (item.chapter || 'Unsorted') !== chapterFilter) return false;
      if (!q) return true;
      const claimsText = item.rubricClaims.map((c) => c.label).join(' ');
      const haystack = `${item.id} ${item.chapter} ${item.topic} ${item.prompt} ${item.sampleAnswer} ${claimsText}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [allFrqs, chapterFilter, search]);

  const groupedFrqs = useMemo(() => {
    const map = new Map<string, { chapter: string; topic: string; items: FrqPrompt[] }>();
    for (const f of filteredFrqs) {
      const ch = f.chapter || 'Unsorted';
      const tp = f.topic || 'Synthesis';
      const k = `frq::${topicCompositeKey(ch, tp)}`;
      if (!map.has(k)) map.set(k, { chapter: ch, topic: tp, items: [] });
      map.get(k)!.items.push(f);
    }
    return Array.from(map.entries()).sort(
      (a, b) => a[1].chapter.localeCompare(b[1].chapter) || a[1].topic.localeCompare(b[1].topic)
    );
  }, [filteredFrqs]);

  // Filtered key-point cards
  const filteredCards = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allCards.filter((item) => {
      if (chapterFilter && (item.chapter || 'Unsorted') !== chapterFilter) return false;
      if (!q) return true;
      const haystack = `${item.id} ${item.chapter} ${item.topic} ${item.point} ${(item.bullets || []).join(' ')}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [allCards, chapterFilter, search]);

  const groupedCards = useMemo(() => {
    const map = new Map<string, { chapter: string; items: KeyPointCard[] }>();
    for (const c of filteredCards) {
      const ch = c.chapter || 'Unsorted';
      const k = `cards::${ch}`;
      if (!map.has(k)) map.set(k, { chapter: ch, items: [] });
      map.get(k)!.items.push(c);
    }
    return Array.from(map.entries()).sort((a, b) => a[1].chapter.localeCompare(b[1].chapter));
  }, [filteredCards]);

  const openCardEditor = (card: KeyPointCard | null) => {
    if (card) {
      setEditingCard(card);
      setCardChapter(card.chapter);
      setCardTopic(card.topic);
      setCardContent(card.bullets && card.bullets.length > 0 ? card.bullets.join('\n') : card.point);
    } else {
      setEditingCard(null);
      setCardChapter(chapterFilter || '');
      setCardTopic('');
      setCardContent('');
    }
    setCardEditorOpen(true);
  };

  const handleSaveCard = (e: React.FormEvent) => {
    e.preventDefault();
    const lines = cardContent
      .split('\n')
      .map((s) => s.replace(/^[-•*]\s*/, '').trim())
      .filter(Boolean);
    if (!lines.length) return;
    const isMultiLine = lines.length > 1;
    const pointText = isMultiLine ? lines.join(' · ') : lines[0];
    const bullets = isMultiLine ? lines.slice(0, 6) : undefined;
    const now = new Date().toISOString();

    if (editingCard) {
      mutateActiveWorkspace((ws) => ({
        ...ws,
        cards: ws.cards.map((c) =>
          c.id === editingCard.id
            ? {
                ...c,
                chapter: cardChapter.trim() || 'Unsorted',
                topic: cardTopic.trim() || 'General',
                point: pointText,
                bullets,
                cardKind: 'keypoint',
                updatedAt: now,
              }
            : c
        ),
      }));
      pushToast('Card updated', 'success');
    } else {
      const card: KeyPointCard = {
        id: `card-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        chapter: cardChapter.trim() || 'Unsorted',
        topic: cardTopic.trim() || 'General',
        point: pointText,
        bullets,
        cardKind: 'keypoint',
        reviewedAt: null,
        updatedAt: now,
      };
      mutateActiveWorkspace((ws) => ({ ...ws, cards: [...ws.cards, card] }));
      pushToast('Key-point card added', 'success');
    }
    setTab('cards');
    setCardEditorOpen(false);
    setEditingCard(null);
    setCardContent('');
  };

  const toggleGroup = (key: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const openAddModal = (initialKind?: BankTab) => {
    setAddKind(initialKind || tab);
    setAddStep('choose');
    setImportErrors([]);
    setImportDuplicates([]);
    setImportText('');
    setAddOpen(true);
  };

  useEffect(() => {
    const onDockAction = (e: Event) => {
      const detail = (e as CustomEvent<{ view?: string }>).detail;
      if (detail?.view === 'library') {
        openAddModal(tab);
      }
    };
    window.addEventListener(DOCK_ACTION_EVENT, onDockAction);
    return () => window.removeEventListener(DOCK_ACTION_EVENT, onDockAction);
  }, [tab]);

  const handleCopyPromptGuide = async (kind: BankTab) => {
    if (kind === 'cards') return;
    const text = kind === 'mcq' ? MCQ_PROMPT_GUIDE_MD : FRQ_PROMPT_GUIDE_MD;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedGuide(kind);
      pushToast(
        `Copied ${kind === 'mcq' ? 'MCQ' : 'FRQ'} Markdown prompt guide. Paste it into any AI tool with your notes.`,
        'success'
      );
      window.setTimeout(() => setCopiedGuide((cur) => (cur === kind ? null : cur)), 2500);
    } catch {
      pushToast('Could not access clipboard. Select and copy manually.', 'warning');
    }
  };

  const handleJsonFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setImportText(reader.result);
        setImportErrors([]);
        setImportDuplicates([]);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const openEditor = (q: Question | null) => {
    if (q) {
      setIsNew(false);
      setEditing(q);
      setDraftId(q.id);
      setDraftChapter(q.chapter);
      setDraftTopic(q.topic);
      setDraftKeywords(q.keywords.join(', '));
      setDraftStem(q.question);
      setDraftOptions([...q.options]);
      setDraftAnswer(q.answer);
      setDraftExplanation(q.explanation);
      setDraftVariants((q.variants || []).map((v) => ({ ...v, options: [...v.options] })));
      setDraftCitePage(q.citation?.pageNum ? String(q.citation.pageNum) : '');
      setDraftCiteFigure(q.citation?.figureId || '');
      setDraftCiteChapter(q.citation?.chapterId || '');
    } else {
      setIsNew(true);
      setEditing(null);
      setDraftId(`q-${Date.now().toString(36)}`);
      setDraftChapter(chapterFilter || '');
      setDraftTopic('');
      setDraftKeywords('');
      setDraftStem('');
      setDraftOptions(['', '', '', '']);
      setDraftAnswer(0);
      setDraftExplanation('');
      setDraftVariants([]);
      setDraftCitePage('');
      setDraftCiteFigure('');
      setDraftCiteChapter('');
    }
  };

  const openFrqEditor = (p: FrqPrompt | null) => {
    if (p) {
      setFrqDraft({
        ...p,
        rubricClaims: p.rubricClaims.map((c) => ({ ...c })),
      });
    } else {
      const ch = chapterFilter || activeWorkspace.questions[0]?.chapter || '';
      const tp = activeWorkspace.questions[0]?.topic || '';
      setFrqDraft(makeEmptyFrq(ch, tp));
    }
  };

  const handleSaveFrq = (e: React.FormEvent) => {
    e.preventDefault();
    if (!frqDraft || !frqDraft.prompt.trim()) return;
    const chapter = frqDraft.chapter.trim() || 'Unsorted';
    const topic = frqDraft.topic.trim() || 'Synthesis';
    const conceptId =
      frqDraft.conceptId.trim() || `${chapter}:${topic}`.toLowerCase().replace(/\s+/g, '-');
    const cleanClaims: FrqRubricClaim[] = frqDraft.rubricClaims
      .filter((c) => c.label.trim().length > 0)
      .map((c, idx) => ({
        id: c.id || `c${idx + 1}`,
        label: c.label.trim(),
        weight: Math.max(0.5, Number(c.weight) || 1),
        conceptId: c.conceptId.trim() || conceptId,
      }));
    if (!cleanClaims.length) {
      pushToast('Add at least one rubric claim.', 'warning');
      return;
    }
    const saved: FrqPrompt = {
      ...frqDraft,
      chapter,
      topic,
      conceptId,
      prompt: frqDraft.prompt.trim(),
      sampleAnswer: frqDraft.sampleAnswer.trim(),
      rubricClaims: cleanClaims,
      updatedAt: new Date().toISOString(),
    };
    upsertFrqPrompt(saved);
    setFrqDraft(null);
    setTab('frq');
    pushToast('FRQ prompt saved.', 'success');
  };

  const handlePracticeFrq = (id: string) => {
    try {
      window.sessionStorage.setItem('osmosis:frqPromptId', id);
    } catch {
      // ignore storage errors
    }
    setView('frq');
  };

  const handleGenerateAiVariants = async () => {
    if (!editing) return;
    if (!user) {
      openAuthModal('login');
      return;
    }
    setGeneratingVariants(true);
    try {
      const res = await api.generateVariantPack(activeWorkspace.id, editing.id);
      setDraftVariants((prev) => [...prev, ...(res.variants || [])]);
      pushToast(`Generated ${res.variants?.length || 0} variant(s) (2 credits). Save to keep.`, 'success');
    } catch (err) {
      pushToast((err as Error).message || 'Could not generate variants.', 'error');
    } finally {
      setGeneratingVariants(false);
    }
  };

  const saveEditor = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanId = draftId.trim() || `q-${Date.now().toString(36)}`;
    const cleanStem = draftStem.trim();
    const cleanOpts = draftOptions.map((o) => o.trim()).filter(Boolean);
    if (!cleanStem || cleanOpts.length < 2) {
      pushToast('Provide a prompt and at least two non-empty options.', 'warning');
      return;
    }
    const safeAns = Math.max(0, Math.min(cleanOpts.length - 1, draftAnswer));
    const keywords = draftKeywords
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const cleanVariants: QuestionVariant[] = draftVariants
      .map((v) => {
        const opts = v.options.map((o) => o.trim()).filter(Boolean);
        if (!v.question.trim() || opts.length < 2) return null;
        return {
          question: v.question.trim(),
          options: opts,
          answer: Math.max(0, Math.min(opts.length - 1, v.answer)),
          explanation: v.explanation?.trim() || undefined,
        };
      })
      .filter(Boolean) as QuestionVariant[];
    const pageNum = Number(draftCitePage);
    const citation =
      (Number.isInteger(pageNum) && pageNum > 0) || draftCiteFigure.trim() || draftCiteChapter.trim()
        ? {
            ...(editing?.citation || {}),
            pageNum: Number.isInteger(pageNum) && pageNum > 0 ? pageNum : undefined,
            figureId: draftCiteFigure.trim() || undefined,
            chapterId: draftCiteChapter.trim() || undefined,
          }
        : editing?.citation;
    const now = new Date().toISOString();

    if (isNew) {
      if (activeWorkspace.questions.some((x) => x.id === cleanId)) {
        pushToast(`ID "${cleanId}" already exists in this workspace.`, 'error');
        return;
      }
      const created: Question = {
        id: cleanId,
        chapter: draftChapter.trim() || 'Unsorted',
        topic: draftTopic.trim() || 'General',
        keywords,
        question: cleanStem,
        options: cleanOpts,
        answer: safeAns,
        explanation: draftExplanation.trim(),
        citation,
        origin: 'manual',
        variants: cleanVariants,
        progress: createInitialProgress(),
        updatedAt: now,
      };
      mutateActiveWorkspace((ws) => ({ ...ws, questions: [...ws.questions, created] }));
      setTab('mcq');
      pushToast('Question added', 'success');
    } else if (editing) {
      mutateActiveWorkspace((ws) => ({
        ...ws,
        questions: ws.questions.map((x) =>
          x.id === editing.id
            ? {
                ...x,
                chapter: draftChapter.trim() || 'Unsorted',
                topic: draftTopic.trim() || 'General',
                keywords,
                question: cleanStem,
                options: cleanOpts,
                answer: safeAns,
                explanation: draftExplanation.trim(),
                citation,
                variants: cleanVariants,
                updatedAt: now,
              }
            : x
        ),
      }));
      pushToast('Question updated', 'success');
    }

    setEditing(null);
    setIsNew(false);
  };

  const exportActiveJson = () => {
    const slug = activeWorkspace.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    if (tab === 'cards') {
      const payload = {
        formatVersion: 1,
        exportedAt: new Date().toISOString(),
        workspaceName: activeWorkspace.name,
        cards: allCards,
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `osmosis-cards-${slug}.json`;
      a.click();
      URL.revokeObjectURL(url);
      pushToast(`Exported ${allCards.length} card${allCards.length === 1 ? '' : 's'}.`, 'success');
      return;
    }
    if (tab === 'frq') {
      const payload = {
        formatVersion: 1,
        exportedAt: new Date().toISOString(),
        workspaceName: activeWorkspace.name,
        frqPrompts: allFrqs,
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `osmosis-frqs-${slug}.json`;
      a.click();
      URL.revokeObjectURL(url);
      pushToast(`Exported ${allFrqs.length} FRQ prompt${allFrqs.length === 1 ? '' : 's'}.`, 'success');
      return;
    }
    const payload = {
      formatVersion: 2,
      exportedAt: new Date().toISOString(),
      workspaceName: activeWorkspace.name,
      questions: activeWorkspace.questions.map(({ progress: _p, ...rest }) => rest),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `osmosis-questions-${slug}.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast(`Exported ${activeWorkspace.questions.length} questions.`, 'success');
  };

  const toggleSelectId = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const applyBulkMoveChapter = () => {
    const target = bulkChapter.trim();
    if (!target || selectedIds.size === 0) return;
    const now = new Date().toISOString();
    mutateActiveWorkspace((ws) => ({
      ...ws,
      questions: ws.questions.map((q) =>
        selectedIds.has(q.id) ? { ...q, chapter: target, updatedAt: now } : q
      ),
    }));
    pushToast(`Moved ${selectedIds.size} question(s) to "${target}".`, 'success');
    setSelectedIds(new Set());
    setBulkChapter('');
  };

  const applyBulkImportance = (imp: ScopeImportance) => {
    if (selectedIds.size === 0) return;
    const keys = new Set<string>();
    for (const q of activeWorkspace.questions) {
      if (selectedIds.has(q.id)) keys.add(topicCompositeKey(q.chapter, q.topic));
    }
    for (const k of keys) setScopeImportance('topic', k, imp);
    pushToast(`Set ${keys.size} topic(s) to ${SCOPE_IMPORTANCE_LABELS[imp]}.`, 'success');
  };

  const handleSpreadsheetUpdate = (id: string, patch: Partial<Question>) => {
    const existing = activeWorkspace.questions.find((q) => q.id === id);
    if (!existing) return;
    setEditUndoStack((prev) => [...prev.slice(-24), { id, prev: existing }]);
    const now = new Date().toISOString();
    mutateActiveWorkspace((ws) => ({
      ...ws,
      questions: ws.questions.map((q) => (q.id === id ? { ...q, ...patch, updatedAt: now } : q)),
    }));
  };

  const handleSpreadsheetUndo = () => {
    const last = editUndoStack[editUndoStack.length - 1];
    if (!last) return;
    setEditUndoStack((prev) => prev.slice(0, -1));
    mutateActiveWorkspace((ws) => ({
      ...ws,
      questions: ws.questions.map((q) => (q.id === last.id ? last.prev : q)),
    }));
    pushToast(`Reverted ${last.id}`, 'info');
  };

  const handleSpreadsheetAddRow = (created: Question) => {
    mutateActiveWorkspace((ws) => ({ ...ws, questions: [created, ...ws.questions] }));
    pushToast('Added new row', 'success');
  };

  const handleDuplicateSelected = (ids: string[]) => {
    const idSet = new Set(ids);
    const now = new Date().toISOString();
    const copies: Question[] = activeWorkspace.questions
      .filter((q) => idSet.has(q.id))
      .map((q) => ({
        ...q,
        id: `${q.id}-copy-${Math.random().toString(36).slice(2, 5)}`,
        options: [...q.options],
        keywords: [...q.keywords],
        variants: q.variants.map((v) => ({ ...v, options: [...v.options] })),
        progress: createInitialProgress(),
        updatedAt: now,
      }));
    if (!copies.length) return;
    mutateActiveWorkspace((ws) => ({ ...ws, questions: [...copies, ...ws.questions] }));
    setSelectedIds(new Set());
    pushToast(`Duplicated ${copies.length} question(s).`, 'success');
  };

  const handleExportCsv = (rows: Question[]) => {
    const maxOpts = Math.max(4, ...rows.map((r) => r.options.length));
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    const headers = [
      'ID',
      'Chapter',
      'Topic',
      'Question',
      ...Array.from({ length: maxOpts }, (_, i) => `Option ${letters[i] || i + 1}`),
      'Answer',
      'Explanation',
      'Keywords',
      'Page',
    ];
    const escape = (v: string | number | undefined) => {
      const s = v === undefined || v === null ? '' : String(v);
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [
      headers.map(escape).join(','),
      ...rows.map((r) =>
        [
          r.id,
          r.chapter,
          r.topic,
          r.question,
          ...Array.from({ length: maxOpts }, (_, i) => r.options[i] || ''),
          letters[r.answer] || String(r.answer + 1),
          r.explanation,
          r.keywords.join('; '),
          r.citation?.pageNum ?? '',
        ]
          .map(escape)
          .join(',')
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const slug = activeWorkspace.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    a.download = `osmosis-questions-${slug}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast(`Exported ${rows.length} rows to CSV.`, 'success');
  };

  const commitQuestionImport = (items: Question[], strategy: DuplicateStrategy) => {
    mutateActiveWorkspace((ws) => {
      if (strategy === 'replace') {
        return { ...ws, questions: items, activeDraft: null };
      }
      const map = new Map(ws.questions.map((q) => [q.id, q]));
      for (const q of items) {
        if (map.has(q.id)) {
          if (strategy === 'skip') continue;
          const existing = map.get(q.id)!;
          map.set(q.id, { ...q, progress: existing.progress });
        } else {
          map.set(q.id, q);
        }
      }
      return { ...ws, questions: Array.from(map.values()) };
    });
    setTab('mcq');
    setAddOpen(false);
    setImportText('');
    setImportErrors([]);
    setImportDuplicates([]);
    pushToast(`Imported ${items.length} question${items.length === 1 ? '' : 's'}`, 'success');
  };

  const commitFrqImport = (items: FrqPrompt[], strategy: DuplicateStrategy) => {
    mutateActiveWorkspace((ws) => {
      const current = ws.frqPrompts || [];
      if (strategy === 'replace') {
        return { ...ws, frqPrompts: items };
      }
      const map = new Map(current.map((f) => [f.id, f]));
      for (const f of items) {
        if (map.has(f.id)) {
          if (strategy === 'skip') continue;
          const existing = map.get(f.id)!;
          map.set(f.id, { ...f, attempts: existing.attempts });
        } else {
          map.set(f.id, f);
        }
      }
      return { ...ws, frqPrompts: Array.from(map.values()) };
    });
    setTab('frq');
    setAddOpen(false);
    setImportText('');
    setImportErrors([]);
    setImportDuplicates([]);
    pushToast(`Imported ${items.length} FRQ prompt${items.length === 1 ? '' : 's'}`, 'success');
  };

  const commitCardImport = (items: KeyPointCard[], strategy: DuplicateStrategy) => {
    mutateActiveWorkspace((ws) => {
      if (strategy === 'replace') return { ...ws, cards: items };
      const map = new Map(ws.cards.map((c) => [c.id, c]));
      for (const c of items) {
        if (map.has(c.id)) {
          if (strategy === 'skip') continue;
          const existing = map.get(c.id)!;
          map.set(c.id, { ...c, reviewedAt: existing.reviewedAt });
        } else {
          map.set(c.id, c);
        }
      }
      return { ...ws, cards: Array.from(map.values()) };
    });
    setTab('cards');
    setAddOpen(false);
    setImportText('');
    setImportErrors([]);
    setImportDuplicates([]);
    pushToast(`Imported ${items.length} key-point card${items.length === 1 ? '' : 's'}`, 'success');
  };

  const handleValidateImport = () => {
    if (addKind === 'cards') {
      const existingIds = new Set(allCards.map((c) => c.id));
      const res = validateCardImport(importText, existingIds);
      setImportErrors(res.errors);
      setImportDuplicates(res.duplicateIds);
      if (res.errors.length > 0 || res.items.length === 0) return;
      if (importStrategy === 'replace') {
        setPendingReplaceCards(res.items);
        return;
      }
      commitCardImport(res.items, importStrategy);
      return;
    }
    if (addKind === 'frq') {
      const existingIds = new Set(allFrqs.map((f) => f.id));
      const res = validateFrqImport(importText, existingIds);
      setImportErrors(res.errors);
      setImportDuplicates(res.duplicateIds);
      if (res.errors.length > 0 || res.items.length === 0) return;
      if (importStrategy === 'replace') {
        setPendingReplaceFrqs(res.items);
        return;
      }
      commitFrqImport(res.items, importStrategy);
      return;
    }

    const existingIds = new Set(activeWorkspace.questions.map((q) => q.id));
    const res = validateQuestionImport(importText, existingIds);
    setImportErrors(res.errors);
    setImportDuplicates(res.duplicateIds);
    if (res.errors.length > 0 || res.items.length === 0) return;
    if (importStrategy === 'replace') {
      setPendingReplaceMcqs(res.items);
      return;
    }
    commitQuestionImport(res.items, importStrategy);
  };

  const editorOpen = isNew || Boolean(editing);

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4 sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-[var(--text-primary)]">
            Question bank
          </h2>
          <p className="text-xs text-[var(--text-muted)] tabular-nums">
            {tab === 'mcq'
              ? `${filteredMcqs.length} shown of ${activeWorkspace.questions.length} MCQs`
              : tab === 'frq'
              ? `${filteredFrqs.length} shown of ${allFrqs.length} prompts`
              : `${filteredCards.length} shown of ${allCards.length} cards`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={exportActiveJson}
            className="btn-glass inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[var(--text-secondary)]"
          >
            <Download className="h-3.5 w-3.5" />
            Export JSON
          </button>
          <button
            type="button"
            onClick={openShareModal}
            className="btn-glass inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[var(--text-secondary)]"
          >
            <Share2 className="h-3.5 w-3.5" />
            Share
          </button>
          <button
            type="button"
            data-tour="library-add"
            onClick={() => openAddModal(tab)}
            className="btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium"
          >
            <Plus className="h-3.5 w-3.5" />
            Add
          </button>
        </div>
      </div>

      {/* Opinionated mode tab switcher — only shows enabled workspace modes */}
      {(() => {
        const enabled = getEnabledModes(activeWorkspace.settings);
        const showMcq = enabled.includes('mcq');
        const showFrq = enabled.includes('frq');
        const showCards = enabled.includes('cards');
        if (enabled.length <= 1) return null;
        return (
          <div
            role="tablist"
            aria-label="Question bank item type"
            className="inline-flex rounded-xl border border-[var(--glass-line)] bg-[var(--bg-subtle)]/50 p-1"
          >
            {showMcq && (
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'mcq'}
                onClick={() => {
                  setTab('mcq');
                  setChapterFilter('');
                  setSelectedIds(new Set());
                }}
                className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors ${
                  tab === 'mcq'
                    ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-sm'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span>Multiple Choice</span>
                <span className="font-mono text-[11px] tabular-nums opacity-75">
                  {activeWorkspace.questions.length}
                </span>
              </button>
            )}
            {showFrq && (
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'frq'}
                onClick={() => {
                  setTab('frq');
                  setChapterFilter('');
                  setSelectedIds(new Set());
                }}
                className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors ${
                  tab === 'frq'
                    ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-sm'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span>Free Response</span>
                <span className="font-mono text-[11px] tabular-nums opacity-75">{allFrqs.length}</span>
              </button>
            )}
            {showCards && (
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'cards'}
                onClick={() => {
                  setTab('cards');
                  setChapterFilter('');
                  setSelectedIds(new Set());
                }}
                className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors ${
                  tab === 'cards'
                    ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-sm'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span>Key-Point Cards</span>
                <span className="font-mono text-[11px] tabular-nums opacity-75">{allCards.length}</span>
              </button>
            )}
          </div>
        );
      })()}

      {/* Bulk action bar when MCQs are selected */}
      {tab === 'mcq' && selectedIds.size > 0 && (
        <div className="glass-panel flex flex-wrap items-center justify-between gap-3 rounded-xl border-[var(--accent-border)] px-4 py-2.5 text-xs">
          <span className="font-medium text-[var(--text-primary)] tabular-nums">
            {selectedIds.size} selected
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={bulkChapter}
              onChange={(e) => setBulkChapter(e.target.value)}
              placeholder="Move to chapter..."
              className="glass-input h-8 w-40 px-2.5 text-xs"
            />
            <button
              type="button"
              disabled={!bulkChapter.trim()}
              onClick={applyBulkMoveChapter}
              className="btn-glass h-8 px-2.5 text-xs font-medium text-[var(--text-primary)] disabled:opacity-50"
            >
              Move
            </button>
            <button
              type="button"
              onClick={() => applyBulkImportance('core')}
              className="btn-glass h-8 px-2.5 text-xs text-[var(--text-secondary)]"
            >
              Mark {SCOPE_IMPORTANCE_LABELS.core}
            </button>
            <button
              type="button"
              onClick={() => applyBulkImportance('glue')}
              className="btn-glass h-8 px-2.5 text-xs text-[var(--text-secondary)]"
            >
              {SCOPE_IMPORTANCE_LABELS.glue}
            </button>
            <button
              type="button"
              onClick={() => applyBulkImportance('skip')}
              className="btn-glass h-8 px-2.5 text-xs text-[var(--text-secondary)]"
            >
              {SCOPE_IMPORTANCE_LABELS.skip}
            </button>
            <button
              type="button"
              onClick={() => setBulkDeleteOpen(true)}
              className="rounded-lg border border-[var(--state-due)]/40 bg-[var(--state-due-soft)] px-2.5 py-1.5 font-medium text-[var(--state-due)]"
            >
              Delete
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Search, chapter filter & MCQ view toggle */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <label className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              tab === 'mcq'
                ? 'Search stems, options, explanations, keywords, IDs, or variants...'
                : tab === 'frq'
                ? 'Search prompts, rubric claims, chapters, or sample answers...'
                : 'Search key-point cards, chapters, or topics...'
            }
            aria-label="Search question bank"
            className="glass-input h-11 w-full rounded-xl pl-10 pr-3.5 text-sm"
          />
        </label>
        <select
          value={chapterFilter}
          aria-label="Filter by chapter"
          onChange={(e) => setChapterFilter(e.target.value)}
          className="glass-input h-11 rounded-xl px-3.5 text-sm"
        >
          <option value="">All chapters ({chapters.length})</option>
          {chapters.map((ch) => (
            <option key={ch} value={ch}>
              {ch}
            </option>
          ))}
        </select>
        {tab === 'mcq' && (flaggedQuestionIds.size > 0 || flaggedOnly) && (
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              aria-pressed={flaggedOnly}
              onClick={() => setFlaggedOnly((f) => !f)}
              className={`inline-flex h-11 items-center gap-1.5 px-3 text-xs font-medium whitespace-nowrap ${
                flaggedOnly
                  ? 'border border-[var(--state-learning)] bg-[var(--state-learning-soft)] text-[var(--state-learning)]'
                  : 'btn-glass text-[var(--text-secondary)]'
              }`}
            >
              <Flag className={`h-3.5 w-3.5 ${flaggedOnly ? 'fill-current' : ''}`} />
              <span>Flagged ({flaggedQuestionIds.size})</span>
            </button>
            {flaggedQuestionIds.size > 0 && (
              <button
                type="button"
                onClick={() =>
                  startRun({
                    mode: 'targeted',
                    count: 'all',
                    questionIds: Array.from(flaggedQuestionIds),
                    label: 'Flagged for review',
                  })
                }
                className="btn-glass inline-flex h-11 items-center gap-1.5 px-3 text-xs font-medium text-[var(--accent-text)] whitespace-nowrap"
              >
                <Play className="h-3 w-3 fill-current" />
                Review
              </button>
            )}
          </div>
        )}
        {tab !== 'cards' && (
          <div data-tour="library-view-toggle" className="shrink-0">
            <LiquidSegmented<'grouped' | 'spreadsheet'>
              ariaLabel="Question bank layout"
              size="md"
              tone="accent"
              value={mcqViewMode}
              onChange={setMcqViewMode}
              options={[
                {
                  value: 'grouped',
                  label: (
                    <span className="inline-flex items-center gap-1.5">
                      <List className="h-3.5 w-3.5" />
                      Grouped
                    </span>
                  ),
                },
                {
                  value: 'spreadsheet',
                  label: (
                    <span className="inline-flex items-center gap-1.5">
                      <Table2 className="h-3.5 w-3.5" />
                      Spreadsheet
                    </span>
                  ),
                },
              ]}
            />
          </div>
        )}
      </div>

      {/* MCQ & FRQ Spreadsheet Fullscreen Popout */}
      {mcqViewMode === 'spreadsheet' && tab !== 'cards' && (
        <QuestionSpreadsheet
          initialEntity={tab}
          questions={activeWorkspace.questions}
          frqPrompts={allFrqs}
          allChapters={chapters}
          effectiveConfig={effectiveConfig}
          selectedIds={selectedIds}
          onToggleSelect={toggleSelectId}
          onSelectAll={(ids) => setSelectedIds(new Set(ids))}
          onUpdateQuestion={handleSpreadsheetUpdate}
          onAddQuestion={handleSpreadsheetAddRow}
          onDuplicateQuestions={handleDuplicateSelected}
          onDeleteSelected={() => setBulkDeleteOpen(true)}
          onOpenFullEditor={(q) => openEditor(q)}
          onDeleteQuestion={(q) => setDeleteTarget(q)}
          onUpdateFrq={(prompt) => upsertFrqPrompt(prompt)}
          onAddFrq={(prompt) => {
            upsertFrqPrompt(prompt);
            pushToast('Added new FRQ row', 'success');
          }}
          onOpenFullFrqEditor={(prompt) => openFrqEditor(prompt)}
          onDeleteFrq={(prompt) => setFrqDeleteTarget(prompt)}
          onUndoLast={handleSpreadsheetUndo}
          canUndo={editUndoStack.length > 0}
          onExportCsv={handleExportCsv}
          onClose={() => setMcqViewMode('grouped')}
        />
      )}

      {/* MCQ Grouped List */}
      {tab === 'mcq' &&
        (groupedMcqs.length === 0 ? (
          <div className="glass-panel rounded-2xl p-10 text-center space-y-3">
            <p className="text-sm text-[var(--text-muted)]">No questions match your search.</p>
            {activeWorkspace.questions.length === 0 && (
              <button
                type="button"
                onClick={() => openAddModal('mcq')}
                className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium"
              >
                <Plus className="h-3.5 w-3.5" />
                Add questions
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {groupedMcqs.map(([key, group]) => {
              const isOpen = expanded.has(key) || search.trim().length > 0 || groupedMcqs.length <= 2;
              return (
                <section key={key} className="glass-panel overflow-hidden rounded-2xl">
                  <button
                    type="button"
                    onClick={() => toggleGroup(key)}
                    aria-expanded={isOpen}
                    className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-[var(--bg-hover)]/45"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {isOpen ? (
                        <ChevronDown className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                      ) : (
                        <ChevronRight className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                      )}
                      <span className="truncate text-sm font-semibold text-[var(--text-primary)]">
                        {group.topic}
                      </span>
                      <span className="hidden truncate text-xs text-[var(--text-muted)] sm:inline">
                        {group.chapter}
                      </span>
                    </div>
                    <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
                      {group.items.length} Q
                    </span>
                  </button>

                  {isOpen && (
                    <div className="divide-y divide-[var(--border-hairline)] border-t border-[var(--border-hairline)]">
                      {group.items.map((item) => {
                        const stage = getEffectiveStage(item.progress, effectiveConfig);
                        const dotColor =
                          stage === 'mastered'
                            ? 'bg-[var(--state-mastered)]'
                            : stage === 'consolidating'
                            ? 'bg-[var(--state-consolidating)]'
                            : stage === 'learning'
                            ? 'bg-[var(--state-learning)]'
                            : stage === 'due'
                            ? 'bg-[var(--state-due)]'
                            : 'bg-[var(--state-unseen)]';
                        return (
                          <div
                            key={item.id}
                            className="flex items-start justify-between gap-4 px-4 py-3.5 transition-colors hover:bg-[var(--bg-hover)]/35"
                          >
                            <div className="flex min-w-0 flex-1 items-start gap-3">
                              <input
                                type="checkbox"
                                checked={selectedIds.has(item.id)}
                                onChange={() => toggleSelectId(item.id)}
                                aria-label={`Select ${item.id}`}
                                className="mt-1 h-4 w-4 shrink-0 accent-[var(--stripe-accent)]"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--text-muted)]">
                                  <span className="font-mono">{item.id}</span>
                                  <span aria-hidden="true">·</span>
                                  <span className="inline-flex items-center gap-1.5">
                                    <span
                                      className={`h-1.5 w-1.5 rounded-full ${dotColor}`}
                                      aria-hidden="true"
                                    />
                                    {getStageLabel(stage)}
                                  </span>
                                  {item.variants.length > 0 && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span>
                                        {item.variants.length} variant{item.variants.length > 1 ? 's' : ''}
                                      </span>
                                    </>
                                  )}
                                  {item.citation?.pageNum && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="font-mono">p.{item.citation.pageNum}</span>
                                    </>
                                  )}
                                </div>
                                <p className="mt-1 text-sm text-[var(--text-primary)]">{item.question}</p>
                                <div className="mt-1.5 text-xs text-[var(--text-secondary)]">
                                  Answer:{' '}
                                  <span className="font-medium text-[var(--text-primary)]">
                                    {item.options[item.answer]}
                                  </span>
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                aria-label={`Edit ${item.id}`}
                                onClick={() => openEditor(item)}
                                className="rounded-lg p-1.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                aria-label={`Delete ${item.id}`}
                                onClick={() => setDeleteTarget(item)}
                                className="rounded-lg p-1.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--state-due-soft)] hover:text-[var(--state-due)]"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        ))}

      {/* FRQ List */}
      {tab === 'frq' &&
        (groupedFrqs.length === 0 ? (
          <div className="glass-panel rounded-2xl p-10 text-center space-y-3">
            <p className="text-sm text-[var(--text-muted)]">
              {allFrqs.length === 0
                ? 'No FRQ prompts yet. Add them via JSON with our free prompt guide, process a PDF, or create one manually.'
                : 'No FRQ prompts match your search.'}
            </p>
            <button
              type="button"
              onClick={() => openAddModal('frq')}
              className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium"
            >
              <Plus className="h-3.5 w-3.5" />
              Add FRQ prompts
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {groupedFrqs.map(([key, group]) => {
              const isOpen = expanded.has(key) || search.trim().length > 0 || groupedFrqs.length <= 2;
              return (
                <section key={key} className="glass-panel overflow-hidden rounded-2xl">
                  <button
                    type="button"
                    onClick={() => toggleGroup(key)}
                    aria-expanded={isOpen}
                    className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-[var(--bg-hover)]/45"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {isOpen ? (
                        <ChevronDown className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                      ) : (
                        <ChevronRight className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                      )}
                      <span className="truncate text-sm font-semibold text-[var(--text-primary)]">
                        {group.topic}
                      </span>
                      <span className="hidden truncate text-xs text-[var(--text-muted)] sm:inline">
                        {group.chapter}
                      </span>
                    </div>
                    <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
                      {group.items.length} FRQ
                    </span>
                  </button>

                  {isOpen && (
                    <div className="divide-y divide-[var(--border-hairline)] border-t border-[var(--border-hairline)]">
                      {group.items.map((item) => {
                        const totalPts = item.rubricClaims.reduce(
                          (s, c) => s + Math.max(0.5, c.weight || 1),
                          0
                        );
                        const latest = item.attempts[item.attempts.length - 1];
                        return (
                          <div
                            key={item.id}
                            className="flex items-start justify-between gap-4 px-4 py-3.5 transition-colors hover:bg-[var(--bg-hover)]/35"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--text-muted)]">
                                <span className="font-mono">{item.id}</span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums">
                                  {item.rubricClaims.length} claims ({totalPts} pts)
                                </span>
                                {latest && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-mono tabular-nums">
                                      Last: {latest.earnedWeight}/{latest.totalWeight}
                                    </span>
                                  </>
                                )}
                                {item.citation?.pageNum && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-mono">p.{item.citation.pageNum}</span>
                                  </>
                                )}
                              </div>
                              <p className="mt-1 text-sm text-[var(--text-primary)]">{item.prompt}</p>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => handlePracticeFrq(item.id)}
                                className="btn-glass inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)]"
                              >
                                <Play className="h-3 w-3" />
                                Practice
                              </button>
                              <button
                                type="button"
                                aria-label={`Edit ${item.id}`}
                                onClick={() => openFrqEditor(item)}
                                className="rounded-lg p-1.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                aria-label={`Delete ${item.id}`}
                                onClick={() => setFrqDeleteTarget(item)}
                                className="rounded-lg p-1.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--state-due-soft)] hover:text-[var(--state-due)]"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        ))}

      {/* Key-Point Cards List */}
      {tab === 'cards' &&
        (groupedCards.length === 0 ? (
          <div className="glass-panel rounded-2xl p-10 text-center space-y-3">
            <p className="text-sm text-[var(--text-muted)]">
              {allCards.length === 0
                ? 'No key-point cards yet. Add one manually or import JSON.'
                : 'No key-point cards match your search.'}
            </p>
            <button
              type="button"
              onClick={() => openAddModal('cards')}
              className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium"
            >
              <Plus className="h-3.5 w-3.5" />
              Add key-point cards
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {groupedCards.map(([key, group]) => {
              const isOpen = expanded.has(key) || search.trim().length > 0 || groupedCards.length <= 2;
              return (
                <section key={key} className="glass-panel overflow-hidden rounded-2xl">
                  <button
                    type="button"
                    onClick={() => toggleGroup(key)}
                    aria-expanded={isOpen}
                    className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-[var(--bg-hover)]/45"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {isOpen ? (
                        <ChevronDown className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                      ) : (
                        <ChevronRight className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                      )}
                      <span className="truncate text-sm font-semibold text-[var(--text-primary)]">
                        {group.chapter}
                      </span>
                    </div>
                    <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
                      {group.items.length} card{group.items.length === 1 ? '' : 's'}
                    </span>
                  </button>

                  {isOpen && (
                    <div className="divide-y divide-[var(--border-hairline)] border-t border-[var(--border-hairline)]">
                      {group.items.map((card) => (
                        <div
                          key={card.id}
                          className="flex items-start justify-between gap-4 px-4 py-3.5 transition-colors hover:bg-[var(--bg-hover)]/35"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-[var(--text-muted)]">
                              <span>{card.topic}</span>
                              {card.reviewedAt && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-[var(--state-mastered)]">Learned</span>
                                </>
                              )}
                            </div>
                            <p className="mt-1 text-sm text-[var(--text-primary)]">{card.point}</p>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              aria-label="Edit card"
                              onClick={() => openCardEditor(card)}
                              className="rounded-lg p-1.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              aria-label="Delete card"
                              onClick={() => setCardDeleteTarget(card)}
                              className="rounded-lg p-1.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--state-due-soft)] hover:text-[var(--state-due)]"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        ))}

      {/* Unified Add Modal (Free JSON + Prompt Guides / Process PDF Credits / Manual) */}
      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title={
          addStep === 'choose'
            ? 'Add to Question Bank'
            : `Import ${addKind === 'mcq' ? 'MCQs' : addKind === 'frq' ? 'Free Response prompts' : 'Key-Point Cards'} (JSON · Free)`
        }
        description={
          addStep === 'choose'
            ? 'Choose how you want to add multiple-choice questions, free-response prompts, or key-point cards.'
            : 'Paste JSON or load a .json file.'
        }
        size="lg"
        footer={
          addStep === 'json' ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setAddStep('choose');
                  setImportErrors([]);
                  setImportDuplicates([]);
                }}
                className="btn-glass px-3.5 py-2 text-sm font-medium text-[var(--text-secondary)]"
              >
                Back
              </button>
              <button
                type="button"
                disabled={!importText.trim()}
                onClick={handleValidateImport}
                className="btn-primary px-4 py-2 text-sm disabled:opacity-50"
              >
                Validate &amp; import
              </button>
            </>
          ) : undefined
        }
      >
        {addStep === 'choose' ? (
          <div className="space-y-4">
            {/* Target content type toggle */}
            <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--glass-line)] bg-[var(--bg-subtle)]/35 px-3.5 py-2.5">
              <span className="text-xs font-medium text-[var(--text-secondary)]">
                What are you adding?
              </span>
              <div className="inline-flex rounded-lg border border-[var(--glass-line)] bg-[var(--bg-canvas)]/60 p-0.5">
                <button
                  type="button"
                  onClick={() => setAddKind('mcq')}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                    addKind === 'mcq'
                      ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  MCQs
                </button>
                <button
                  type="button"
                  onClick={() => setAddKind('frq')}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                    addKind === 'frq'
                      ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Free Response
                </button>
                <button
                  type="button"
                  onClick={() => setAddKind('cards')}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                    addKind === 'cards'
                      ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Cards
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setAddStep('json')}
                className="group flex flex-col items-start gap-2 rounded-2xl border border-[var(--glass-line)] bg-[var(--bg-subtle)]/40 p-4 text-left transition-colors hover:border-[var(--accent-border)] hover:bg-[var(--bg-hover)]/60"
              >
                <div className="flex w-full items-center justify-between">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--glass-line)] bg-[var(--bg-elevated)] text-[var(--stripe-accent)]">
                    <FileJson className="h-4 w-4" />
                  </div>
                  <span className="font-mono text-[11px] font-medium text-[var(--state-mastered)]">
                    Free
                  </span>
                </div>
                <div className="space-y-1">
                  <div className="text-sm font-semibold text-[var(--text-primary)]">
                    Upload JSON
                  </div>
                  <p className="text-xs leading-relaxed text-[var(--text-muted)]">
                    Import {addKind === 'mcq' ? 'MCQs' : addKind === 'frq' ? 'Free Response prompts' : 'key-point cards'} from a JSON file or pasted text.
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setAddOpen(false);
                  openPdfUpload();
                }}
                className="group flex flex-col items-start gap-2 rounded-2xl border border-[var(--glass-line)] bg-[var(--bg-subtle)]/40 p-4 text-left transition-colors hover:border-[var(--accent-border)] hover:bg-[var(--bg-hover)]/60"
              >
                <div className="flex w-full items-center justify-between">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--glass-line)] bg-[var(--bg-elevated)] text-[var(--stripe-accent)]">
                    <FileText className="h-4 w-4" />
                  </div>
                  <span className="font-mono text-[11px] font-medium text-[var(--accent-text)]">
                    Credits
                  </span>
                </div>
                <div className="space-y-1">
                  <div className="text-sm font-semibold text-[var(--text-primary)]">
                    Process PDF
                  </div>
                  <p className="text-xs leading-relaxed text-[var(--text-muted)]">
                    Auto-generates grounded MCQs, key-point cards, and FRQ rubrics straight from your textbook or slides with page citations.
                  </p>
                </div>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--glass-line)] pt-3">
              <button
                type="button"
                onClick={() => {
                  setAddOpen(false);
                  if (addKind === 'frq') openFrqEditor(null);
                  else if (addKind === 'cards') openCardEditor(null);
                  else openEditor(null);
                }}
                className="text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                + Write a single {addKind === 'mcq' ? 'MCQ' : addKind === 'frq' ? 'prompt' : 'card'} manually
              </button>
              {addKind !== 'cards' && (
                <button
                  type="button"
                  onClick={() => void handleCopyPromptGuide(addKind)}
                  className="btn-glass inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)]"
                >
                  {copiedGuide === addKind ? (
                    <Check className="h-3.5 w-3.5 text-[var(--state-mastered)]" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copiedGuide === addKind
                    ? 'Prompt guide copied'
                    : `Copy ${addKind === 'mcq' ? 'MCQ' : 'Free Response'} prompt guide`}
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Switch between MCQ & FRQ import + copy prompt guide */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--glass-line)] bg-[var(--bg-subtle)]/40 px-3.5 py-2.5">
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setAddKind('mcq');
                    setImportErrors([]);
                    setImportDuplicates([]);
                  }}
                  className={`rounded-md px-2.5 py-1 font-medium ${
                    addKind === 'mcq'
                      ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  MCQs
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAddKind('frq');
                    setImportErrors([]);
                    setImportDuplicates([]);
                  }}
                  className={`rounded-md px-2.5 py-1 font-medium ${
                    addKind === 'frq'
                      ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Free Response
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAddKind('cards');
                    setImportErrors([]);
                    setImportDuplicates([]);
                  }}
                  className={`rounded-md px-2.5 py-1 font-medium ${
                    addKind === 'cards'
                      ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Cards
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {addKind !== 'cards' && (
                  <button
                    type="button"
                    onClick={() => void handleCopyPromptGuide(addKind)}
                    className="btn-glass inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[var(--accent-text)]"
                  >
                    {copiedGuide === addKind ? (
                      <Check className="h-3.5 w-3.5 text-[var(--state-mastered)]" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copiedGuide === addKind ? 'Copied!' : 'Copy Markdown prompt'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="btn-glass inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)]"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Load .json file
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json,.json"
                  onChange={handleJsonFilePick}
                  className="hidden"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs text-[var(--text-secondary)]">
              <label className="inline-flex items-center gap-2">
                <input
                  type="radio"
                  name="bank-imp-strat"
                  checked={importStrategy === 'skip'}
                  onChange={() => setImportStrategy('skip')}
                  className="accent-[var(--stripe-accent)]"
                />
                Skip duplicate IDs
              </label>
              <label className="inline-flex items-center gap-2">
                <input
                  type="radio"
                  name="bank-imp-strat"
                  checked={importStrategy === 'update'}
                  onChange={() => setImportStrategy('update')}
                  className="accent-[var(--stripe-accent)]"
                />
                Update content (keep progress)
              </label>
              <label className="inline-flex items-center gap-2">
                <input
                  type="radio"
                  name="bank-imp-strat"
                  checked={importStrategy === 'replace'}
                  onChange={() => setImportStrategy('replace')}
                  className="accent-[var(--stripe-accent)]"
                />
                Replace entire {addKind === 'mcq' ? 'MCQ' : addKind === 'frq' ? 'Free Response' : 'cards'} bank
              </label>
            </div>

            <textarea
              rows={9}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder={
                addKind === 'mcq'
                  ? JSON.stringify(QUESTION_AUTHORING_SCHEMA, null, 2)
                  : addKind === 'cards'
                  ? JSON.stringify(FLASHCARD_AUTHORING_SCHEMA, null, 2)
                  : JSON.stringify(
                      {
                        frqPrompts: [
                          {
                            id: 'frq-ch1-example',
                            chapter: 'Chapter 1',
                            topic: 'Topic Name',
                            conceptId: 'chapter-1:topic-name',
                            prompt: 'Explain how X drives Y and what happens if X is inhibited.',
                            rubricClaims: [
                              { id: 'c1', label: 'Identifies role of X.', weight: 1 },
                              { id: 'c2', label: 'Connects X to Y causally.', weight: 1 },
                            ],
                            sampleAnswer: 'Concise model answer.',
                          },
                        ],
                      },
                      null,
                      2
                    )
              }
              className="glass-input w-full p-3 font-mono text-xs"
            />

            {importDuplicates.length > 0 && importErrors.length === 0 && (
              <div className="rounded-lg border border-[var(--accent-border)] bg-[var(--accent-soft)] p-3 text-xs text-[var(--accent-text)]">
                Detected {importDuplicates.length} duplicate ID(s):{' '}
                {importDuplicates.slice(0, 6).join(', ')}
              </div>
            )}

            {importErrors.length > 0 && (
              <div className="max-h-40 space-y-1 overflow-y-auto rounded-lg border border-[var(--state-due)]/35 bg-[var(--state-due-soft)] p-3 text-xs text-[var(--state-due)]">
                {importErrors.map((err, i) => (
                  <div key={i}>• {err}</div>
                ))}
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Add / Edit MCQ Modal */}
      <Modal
        open={editorOpen}
        onClose={() => {
          setEditing(null);
          setIsNew(false);
        }}
        title={isNew ? 'Add question' : `Edit ${editing?.id || ''}`}
        size="lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => {
                setEditing(null);
                setIsNew(false);
              }}
              className="btn-glass px-3.5 py-2 text-sm font-medium text-[var(--text-secondary)]"
            >
              Cancel
            </button>
            <button type="submit" form="question-editor-form" className="btn-primary px-4 py-2 text-sm">
              {isNew ? 'Create question' : 'Save changes'}
            </button>
          </>
        }
      >
        <form id="question-editor-form" onSubmit={saveEditor} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="text-xs font-medium text-[var(--text-secondary)]">
              ID
              <input
                type="text"
                disabled={!isNew}
                value={draftId}
                onChange={(e) => setDraftId(e.target.value)}
                className="glass-input mt-1 w-full px-2.5 py-1.5 font-mono text-xs disabled:opacity-60"
              />
            </label>
            <label className="text-xs font-medium text-[var(--text-secondary)]">
              Chapter
              <input
                type="text"
                value={draftChapter}
                onChange={(e) => setDraftChapter(e.target.value)}
                placeholder="e.g. Cell Biology"
                className="glass-input mt-1 w-full px-2.5 py-1.5 text-sm"
              />
            </label>
            <label className="text-xs font-medium text-[var(--text-secondary)]">
              Topic
              <input
                type="text"
                value={draftTopic}
                onChange={(e) => setDraftTopic(e.target.value)}
                placeholder="e.g. Membranes & Transport"
                className="glass-input mt-1 w-full px-2.5 py-1.5 text-sm"
              />
            </label>
          </div>

          <label className="block text-xs font-medium text-[var(--text-secondary)]">
            Question prompt
            <textarea
              required
              rows={3}
              value={draftStem}
              onChange={(e) => setDraftStem(e.target.value)}
              className="glass-input mt-1 w-full px-3 py-2 text-sm"
            />
          </label>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-medium text-[var(--text-secondary)]">
              <span>Options (select correct answer)</span>
              <button
                type="button"
                onClick={() => setDraftOptions((o) => [...o, ''])}
                className="text-[var(--accent-text)] hover:underline"
              >
                + Add option
              </button>
            </div>
            {draftOptions.map((opt, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <input
                  type="radio"
                  name="q-editor-ans"
                  checked={draftAnswer === idx}
                  onChange={() => setDraftAnswer(idx)}
                  aria-label={`Mark option ${idx + 1} correct`}
                  className="h-4 w-4 accent-[var(--stripe-accent)]"
                />
                <input
                  type="text"
                  value={opt}
                  onChange={(e) =>
                    setDraftOptions((prev) => prev.map((x, i) => (i === idx ? e.target.value : x)))
                  }
                  placeholder={`Option ${idx + 1}`}
                  className="glass-input flex-1 px-3 py-1.5 text-sm"
                />
                {draftOptions.length > 2 && (
                  <button
                    type="button"
                    aria-label={`Remove option ${idx + 1}`}
                    onClick={() => {
                      setDraftOptions((prev) => prev.filter((_, i) => i !== idx));
                      setDraftAnswer((a) => (a >= idx && a > 0 ? a - 1 : a));
                    }}
                    className="p-1 text-[var(--text-muted)] hover:text-[var(--state-due)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>

          <label className="block text-xs font-medium text-[var(--text-secondary)]">
            Explanation
            <textarea
              rows={2}
              value={draftExplanation}
              onChange={(e) => setDraftExplanation(e.target.value)}
              className="glass-input mt-1 w-full px-3 py-2 text-sm"
            />
          </label>

          <label className="block text-xs font-medium text-[var(--text-secondary)]">
            Keywords (comma-separated)
            <input
              type="text"
              value={draftKeywords}
              onChange={(e) => setDraftKeywords(e.target.value)}
              placeholder="osmosis, tonicity, gradient"
              className="glass-input mt-1 w-full px-3 py-1.5 text-sm"
            />
          </label>

          {/* Source citation metadata */}
          <div className="grid grid-cols-1 gap-3 border-t border-[var(--border-hairline)] pt-4 sm:grid-cols-3">
            <label className="text-xs font-medium text-[var(--text-secondary)]">
              Citation chapter ID
              <input
                type="text"
                value={draftCiteChapter}
                onChange={(e) => setDraftCiteChapter(e.target.value)}
                placeholder="e.g. ch-1"
                className="glass-input mt-1 w-full px-2.5 py-1.5 font-mono text-xs"
              />
            </label>
            <label className="text-xs font-medium text-[var(--text-secondary)]">
              Source page #
              <input
                type="number"
                min={1}
                value={draftCitePage}
                onChange={(e) => setDraftCitePage(e.target.value)}
                placeholder="e.g. 42"
                className="glass-input mt-1 w-full px-2.5 py-1.5 font-mono text-xs"
              />
            </label>
            <label className="text-xs font-medium text-[var(--text-secondary)]">
              Figure ID
              <input
                type="text"
                value={draftCiteFigure}
                onChange={(e) => setDraftCiteFigure(e.target.value)}
                placeholder="e.g. Fig 3.2"
                className="glass-input mt-1 w-full px-2.5 py-1.5 font-mono text-xs"
              />
            </label>
          </div>

          {/* Full Variant CRUD */}
          <div className="space-y-3 border-t border-[var(--border-hairline)] pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--text-primary)]">
                Variants ({draftVariants.length})
              </span>
              <div className="flex items-center gap-2">
                {!isNew && editing && (
                  <button
                    type="button"
                    disabled={generatingVariants}
                    onClick={handleGenerateAiVariants}
                    className="btn-glass inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-[var(--accent-text)] disabled:opacity-50"
                  >
                    <Sparkles className="h-3 w-3" />
                    {generatingVariants ? 'Generating...' : 'Generate variants (2 cr)'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    setDraftVariants((prev) => [
                      ...prev,
                      { question: '', options: ['', '', '', ''], answer: 0, explanation: '' },
                    ])
                  }
                  className="text-xs font-medium text-[var(--accent-text)] hover:underline"
                >
                  + Add variant
                </button>
              </div>
            </div>

            {draftVariants.map((v, vi) => (
              <div
                key={vi}
                className="space-y-2 rounded-xl border border-[var(--glass-line)] bg-[var(--bg-canvas)]/45 p-3"
              >
                <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                  <span>Variant {vi + 1}</span>
                  <button
                    type="button"
                    onClick={() => setDraftVariants((prev) => prev.filter((_, idx) => idx !== vi))}
                    className="text-[var(--state-due)] hover:underline"
                  >
                    Remove
                  </button>
                </div>
                <textarea
                  rows={2}
                  value={v.question}
                  onChange={(e) =>
                    setDraftVariants((prev) =>
                      prev.map((item, idx) => (idx === vi ? { ...item, question: e.target.value } : item))
                    )
                  }
                  placeholder="Alternate phrasing of the same idea..."
                  className="glass-input w-full px-2.5 py-1.5 text-xs"
                />
                <div className="space-y-1.5">
                  {v.options.map((opt, oi) => (
                    <div key={oi} className="flex items-center gap-2">
                      <input
                        type="radio"
                        name={`var-${vi}-ans`}
                        checked={v.answer === oi}
                        onChange={() =>
                          setDraftVariants((prev) =>
                            prev.map((item, idx) => (idx === vi ? { ...item, answer: oi } : item))
                          )
                        }
                        className="h-3.5 w-3.5 accent-[var(--stripe-accent)]"
                      />
                      <input
                        type="text"
                        value={opt}
                        onChange={(e) =>
                          setDraftVariants((prev) =>
                            prev.map((item, idx) =>
                              idx === vi
                                ? {
                                    ...item,
                                    options: item.options.map((x, j) => (j === oi ? e.target.value : x)),
                                  }
                                : item
                            )
                          )
                        }
                        placeholder={`Option ${oi + 1}`}
                        className="glass-input flex-1 px-2.5 py-1 text-xs"
                      />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </form>
      </Modal>

      {/* Add / Edit FRQ Prompt Modal */}
      <Modal
        open={Boolean(frqDraft)}
        onClose={() => setFrqDraft(null)}
        title={
          frqDraft && allFrqs.some((p) => p.id === frqDraft.id)
            ? 'Edit FRQ prompt'
            : 'New FRQ prompt'
        }
        size="lg"
      >
        {frqDraft && (
          <form onSubmit={handleSaveFrq} className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Chapter
                <input
                  type="text"
                  required
                  value={frqDraft.chapter}
                  onChange={(e) => setFrqDraft({ ...frqDraft, chapter: e.target.value })}
                  className="glass-input mt-1 w-full px-3 py-2 text-sm"
                />
              </label>
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Topic
                <input
                  type="text"
                  required
                  value={frqDraft.topic}
                  onChange={(e) => setFrqDraft({ ...frqDraft, topic: e.target.value })}
                  className="glass-input mt-1 w-full px-3 py-2 text-sm"
                />
              </label>
            </div>

            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Prompt
              <textarea
                required
                rows={3}
                value={frqDraft.prompt}
                onChange={(e) => setFrqDraft({ ...frqDraft, prompt: e.target.value })}
                placeholder="Explain how proton gradients couple oxidation to ATP synthesis..."
                className="glass-input mt-1 w-full px-3 py-2 text-sm"
              />
            </label>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[var(--text-secondary)]">
                  Rubric claims (3–5 recommended)
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setFrqDraft({
                      ...frqDraft,
                      rubricClaims: [
                        ...frqDraft.rubricClaims,
                        {
                          id: `c${frqDraft.rubricClaims.length + 1}-${Date.now().toString(36).slice(-2)}`,
                          label: '',
                          weight: 1,
                          conceptId: frqDraft.conceptId,
                        },
                      ],
                    })
                  }
                  className="text-xs font-medium text-[var(--accent-text)] hover:underline"
                >
                  + Add claim
                </button>
              </div>
              {frqDraft.rubricClaims.map((claim, idx) => (
                <div key={claim.id} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={claim.label}
                    placeholder={`Claim ${idx + 1}`}
                    onChange={(e) => {
                      const next = [...frqDraft.rubricClaims];
                      next[idx] = { ...claim, label: e.target.value };
                      setFrqDraft({ ...frqDraft, rubricClaims: next });
                    }}
                    className="glass-input flex-1 px-3 py-1.5 text-sm"
                  />
                  <input
                    type="number"
                    min={0.5}
                    max={5}
                    step={0.5}
                    value={claim.weight}
                    onChange={(e) => {
                      const next = [...frqDraft.rubricClaims];
                      next[idx] = { ...claim, weight: Number(e.target.value) || 1 };
                      setFrqDraft({ ...frqDraft, rubricClaims: next });
                    }}
                    aria-label={`Claim ${idx + 1} weight`}
                    className="glass-input w-20 px-2.5 py-1.5 font-mono text-sm tabular-nums"
                  />
                  {frqDraft.rubricClaims.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setFrqDraft({
                          ...frqDraft,
                          rubricClaims: frqDraft.rubricClaims.filter((_, i) => i !== idx),
                        })
                      }
                      aria-label={`Remove claim ${idx + 1}`}
                      className="rounded p-1.5 text-[var(--text-muted)] hover:text-[var(--state-due)]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Sample reference answer
              <textarea
                rows={3}
                value={frqDraft.sampleAnswer}
                onChange={(e) => setFrqDraft({ ...frqDraft, sampleAnswer: e.target.value })}
                className="glass-input mt-1 w-full px-3 py-2 text-sm"
              />
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setFrqDraft(null)}
                className="btn-glass px-3.5 py-2 text-sm"
              >
                Cancel
              </button>
              <button type="submit" className="btn-primary px-4 py-2 text-sm">
                Save prompt
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Confirm dialogs */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete question"
        message={`Delete "${deleteTarget?.id || ''}" from this workspace? Its review history will be removed.`}
        confirmLabel="Delete"
        destructive
        onConfirm={() => {
          if (deleteTarget) {
            mutateActiveWorkspace((ws) => ({
              ...ws,
              questions: ws.questions.filter((q) => q.id !== deleteTarget.id),
            }));
          }
          setDeleteTarget(null);
        }}
        onCancel={() => setDeleteTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(frqDeleteTarget)}
        title="Delete FRQ prompt"
        message="Remove this FRQ prompt and its recorded attempts from the workspace?"
        confirmLabel="Delete prompt"
        destructive
        onConfirm={() => {
          if (frqDeleteTarget) deleteFrqPrompt(frqDeleteTarget.id);
          setFrqDeleteTarget(null);
        }}
        onCancel={() => setFrqDeleteTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(pendingReplaceMcqs)}
        title="Replace entire MCQ bank"
        message={`Replace all ${activeWorkspace.questions.length} existing questions with ${pendingReplaceMcqs?.length || 0} imported question(s)? This cannot be undone.`}
        confirmLabel="Replace bank"
        destructive
        onConfirm={() => {
          if (pendingReplaceMcqs) commitQuestionImport(pendingReplaceMcqs, 'replace');
          setPendingReplaceMcqs(null);
        }}
        onCancel={() => setPendingReplaceMcqs(null)}
      />

      <ConfirmDialog
        open={Boolean(pendingReplaceFrqs)}
        title="Replace entire FRQ bank"
        message={`Replace all ${allFrqs.length} existing FRQ prompts with ${pendingReplaceFrqs?.length || 0} imported prompt(s)? This cannot be undone.`}
        confirmLabel="Replace FRQs"
        destructive
        onConfirm={() => {
          if (pendingReplaceFrqs) commitFrqImport(pendingReplaceFrqs, 'replace');
          setPendingReplaceFrqs(null);
        }}
        onCancel={() => setPendingReplaceFrqs(null)}
      />

      <ConfirmDialog
        open={bulkDeleteOpen}
        title="Delete selected questions"
        message={`Delete ${selectedIds.size} selected question(s) and their review history?`}
        confirmLabel="Delete selected"
        destructive
        onConfirm={() => {
          mutateActiveWorkspace((ws) => ({
            ...ws,
            questions: ws.questions.filter((q) => !selectedIds.has(q.id)),
          }));
          pushToast(`Deleted ${selectedIds.size} question(s).`, 'info');
          setSelectedIds(new Set());
          setBulkDeleteOpen(false);
        }}
        onCancel={() => setBulkDeleteOpen(false)}
      />

      {/* Add / Edit Key-Point Card Modal */}
      <Modal
        open={cardEditorOpen}
        onClose={() => {
          setCardEditorOpen(false);
          setEditingCard(null);
        }}
        title={editingCard ? 'Edit key-point card' : 'Add key-point card'}
        description="Write a crisp takeaway. Use multiple lines for bullet points."
        size="sm"
        footer={
          <>
            <button
              type="button"
              onClick={() => {
                setCardEditorOpen(false);
                setEditingCard(null);
              }}
              className="btn-glass px-3.5 py-2 text-sm font-medium text-[var(--text-secondary)]"
            >
              Cancel
            </button>
            <button type="submit" form="bank-card-form" className="btn-primary px-4 py-2 text-sm">
              {editingCard ? 'Save changes' : 'Save card'}
            </button>
          </>
        }
      >
        <form id="bank-card-form" onSubmit={handleSaveCard} className="space-y-3.5">
          <label className="block text-sm font-medium text-[var(--text-secondary)]">
            Chapter
            <input
              type="text"
              value={cardChapter}
              onChange={(e) => setCardChapter(e.target.value)}
              placeholder="e.g. Cell Biology"
              className="glass-input mt-1 w-full px-3 py-2 text-sm"
            />
          </label>
          <label className="block text-sm font-medium text-[var(--text-secondary)]">
            Topic
            <input
              type="text"
              value={cardTopic}
              onChange={(e) => setCardTopic(e.target.value)}
              placeholder="e.g. Membranes & Transport"
              className="glass-input mt-1 w-full px-3 py-2 text-sm"
            />
          </label>
          <label className="block text-sm font-medium text-[var(--text-secondary)]">
            Key takeaway
            <textarea
              required
              rows={5}
              value={cardContent}
              onChange={(e) => setCardContent(e.target.value)}
              placeholder="One crisp idea worth retaining (or one bullet per line)..."
              className="glass-input mt-1 w-full px-3 py-2 text-sm"
            />
          </label>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(cardDeleteTarget)}
        title="Delete key-point card"
        message={`Delete "${cardDeleteTarget?.point.slice(0, 60) || ''}..."?`}
        confirmLabel="Delete card"
        destructive
        onConfirm={() => {
          if (cardDeleteTarget) {
            mutateActiveWorkspace((ws) => ({
              ...ws,
              cards: ws.cards.filter((c) => c.id !== cardDeleteTarget.id),
            }));
            pushToast('Key-point card deleted.', 'info');
          }
          setCardDeleteTarget(null);
        }}
        onCancel={() => setCardDeleteTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(pendingReplaceCards)}
        title="Replace all key-point cards"
        message={`Replace all ${allCards.length} existing cards with ${pendingReplaceCards?.length || 0} imported card(s)? This cannot be undone.`}
        confirmLabel="Replace cards"
        destructive
        onConfirm={() => {
          if (pendingReplaceCards) commitCardImport(pendingReplaceCards, 'replace');
          setPendingReplaceCards(null);
        }}
        onCancel={() => setPendingReplaceCards(null)}
      />
    </div>
  );
}
