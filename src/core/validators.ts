import type { FrqPrompt, FrqRubricClaim, KeyPointCard, Question, QuestionVariant } from './types';
import { createInitialProgress } from './seed';
import { ensureProgress } from './engine';

export interface ValidationResult<T> {
  items: T[];
  errors: string[];
  duplicateIds: string[];
}

export function validateQuestionImport(
  rawText: string,
  existingIds: Set<string> = new Set()
): ValidationResult<Question> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    return {
      items: [],
      errors: [`Invalid JSON syntax: ${(err as Error).message}`],
      duplicateIds: [],
    };
  }

  const list = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { questions?: unknown }).questions)
    ? (parsed as { questions: unknown[] }).questions
    : null;

  if (!list || !list.length) {
    return {
      items: [],
      errors: ['Expected a non-empty JSON array or an object with a "questions" array.'],
      duplicateIds: [],
    };
  }

  const items: Question[] = [];
  const errors: string[] = [];
  const duplicateIds: string[] = [];
  const seenInBatch = new Set<string>();
  const ts = new Date().toISOString();

  list.forEach((entry, idx) => {
    const label = `Question #${idx + 1}`;
    if (!entry || typeof entry !== 'object') {
      errors.push(`${label}: must be an object.`);
      return;
    }
    const q = entry as Record<string, unknown>;
    const stem = String(q.question ?? '').trim();
    if (!stem) {
      errors.push(`${label}: missing non-empty "question" text.`);
      return;
    }
    if (!Array.isArray(q.options) || q.options.length < 2) {
      errors.push(`${label}: "options" must be an array with at least 2 choices.`);
      return;
    }
    const options = q.options.map((o) => String(o ?? '').trim());
    if (options.some((o) => !o)) {
      errors.push(`${label}: all answer options must be non-empty strings.`);
      return;
    }
    const answer = Number(q.answer);
    if (!Number.isInteger(answer) || answer < 0 || answer >= options.length) {
      errors.push(`${label}: "answer" must be a zero-based integer between 0 and ${options.length - 1}.`);
      return;
    }

    const id = String(q.id ?? '').trim() || `import-${Date.now()}-${idx}`;
    if (seenInBatch.has(id)) {
      errors.push(`${label}: duplicate ID "${id}" inside this import file.`);
      return;
    }
    seenInBatch.add(id);
    if (existingIds.has(id)) duplicateIds.push(id);

    const optionExplanations =
      Array.isArray(q.optionExplanations) && q.optionExplanations.length === options.length
        ? q.optionExplanations.map((o) => String(o ?? '').trim())
        : undefined;

    const variants: QuestionVariant[] = [];
    if (Array.isArray(q.variants)) {
      q.variants.forEach((vEntry, vIdx) => {
        if (!vEntry || typeof vEntry !== 'object') {
          errors.push(`${label}, variant #${vIdx + 1}: must be an object.`);
          return;
        }
        const v = vEntry as Record<string, unknown>;
        const vStem = String(v.question ?? '').trim();
        const vOptions = Array.isArray(v.options) ? v.options.map((o) => String(o ?? '').trim()) : [];
        const vAns = Number(v.answer);
        if (!vStem || vOptions.length < 2 || vOptions.some((o) => !o) || !Number.isInteger(vAns) || vAns < 0 || vAns >= vOptions.length) {
          errors.push(`${label}, variant #${vIdx + 1}: requires question, non-empty options, and valid zero-based answer.`);
          return;
        }
        const vOptExp =
          Array.isArray(v.optionExplanations) && v.optionExplanations.length === vOptions.length
            ? v.optionExplanations.map((o) => String(o ?? '').trim())
            : undefined;
        variants.push({
          question: vStem,
          options: vOptions,
          answer: vAns,
          explanation: String(v.explanation ?? '').trim() || undefined,
          optionExplanations: vOptExp,
        });
      });
    } else if (q.variants !== undefined && q.variants !== null) {
      errors.push(`${label}: "variants" must be an array when provided.`);
    }

    items.push({
      id,
      chapter: String(q.chapter ?? 'Unsorted').trim() || 'Unsorted',
      topic: String(q.topic ?? 'General').trim() || 'General',
      keywords: Array.isArray(q.keywords)
        ? q.keywords.map((k) => String(k ?? '').trim()).filter(Boolean).slice(0, 20)
        : [],
      question: stem,
      options,
      answer,
      explanation: String(q.explanation ?? '').trim(),
      optionExplanations,
      variants,
      progress: q.progress && typeof q.progress === 'object'
        ? ensureProgress(q.progress as Partial<Question['progress']>)
        : createInitialProgress(),
      updatedAt: ts,
    });
  });

  return { items, errors, duplicateIds };
}

export function validateFrqImport(
  rawText: string,
  existingIds: Set<string> = new Set()
): ValidationResult<FrqPrompt> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    return {
      items: [],
      errors: [`Invalid JSON syntax: ${(err as Error).message}`],
      duplicateIds: [],
    };
  }

  const obj = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  const list = Array.isArray(parsed)
    ? parsed
    : obj && Array.isArray(obj.frqPrompts)
    ? (obj.frqPrompts as unknown[])
    : obj && Array.isArray(obj.frqs)
    ? (obj.frqs as unknown[])
    : null;

  if (!list || !list.length) {
    return {
      items: [],
      errors: ['Expected a non-empty JSON array or an object with a "frqPrompts" (or "frqs") array.'],
      duplicateIds: [],
    };
  }

  const items: FrqPrompt[] = [];
  const errors: string[] = [];
  const duplicateIds: string[] = [];
  const seen = new Set<string>();
  const ts = new Date().toISOString();

  list.forEach((entry, idx) => {
    const label = `FRQ #${idx + 1}`;
    if (!entry || typeof entry !== 'object') {
      errors.push(`${label}: must be an object.`);
      return;
    }
    const f = entry as Record<string, unknown>;
    const prompt = String(f.prompt ?? '').trim();
    if (!prompt) {
      errors.push(`${label}: missing non-empty "prompt" text.`);
      return;
    }
    const rawClaims = Array.isArray(f.rubricClaims) ? f.rubricClaims : [];
    const chapter = String(f.chapter ?? 'Unsorted').trim() || 'Unsorted';
    const topic = String(f.topic ?? 'Synthesis').trim() || 'Synthesis';
    const conceptId =
      String(f.conceptId ?? '').trim() ||
      `${chapter}:${topic}`.toLowerCase().replace(/\s+/g, '-');

    const rubricClaims: FrqRubricClaim[] = [];
    rawClaims.forEach((cEntry, cIdx) => {
      if (!cEntry || typeof cEntry !== 'object') return;
      const c = cEntry as Record<string, unknown>;
      const claimLabel = String(c.label ?? '').trim();
      if (!claimLabel) return;
      const weight = Math.max(0.5, Math.min(10, Number(c.weight) || 1));
      rubricClaims.push({
        id: String(c.id ?? '').trim() || `c${cIdx + 1}`,
        label: claimLabel,
        weight,
        conceptId: String(c.conceptId ?? '').trim() || conceptId,
      });
    });

    if (rubricClaims.length === 0) {
      errors.push(`${label}: "rubricClaims" must contain at least 1 claim with a non-empty "label".`);
      return;
    }

    const id = String(f.id ?? '').trim() || `frq-import-${Date.now()}-${idx}`;
    if (seen.has(id)) {
      errors.push(`${label}: duplicate ID "${id}" inside this import file.`);
      return;
    }
    seen.add(id);
    if (existingIds.has(id)) duplicateIds.push(id);

    items.push({
      id,
      conceptId,
      chapter,
      topic,
      prompt,
      rubricClaims,
      sampleAnswer: String(f.sampleAnswer ?? '').trim(),
      attempts: Array.isArray(f.attempts) ? (f.attempts as FrqPrompt['attempts']) : [],
      updatedAt: ts,
    });
  });

  return { items, errors, duplicateIds };
}


export function validateCardImport(
  rawText: string,
  existingIds: Set<string> = new Set()
): ValidationResult<KeyPointCard> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    return {
      items: [],
      errors: [`Invalid JSON syntax: ${(err as Error).message}`],
      duplicateIds: [],
    };
  }

  const list = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { cards?: unknown }).cards)
    ? (parsed as { cards: unknown[] }).cards
    : null;

  if (!list || !list.length) {
    return {
      items: [],
      errors: ['Expected a non-empty JSON array or an object with a "cards" array.'],
      duplicateIds: [],
    };
  }

  const items: KeyPointCard[] = [];
  const errors: string[] = [];
  const duplicateIds: string[] = [];
  const seen = new Set<string>();
  const ts = new Date().toISOString();

  list.forEach((entry, idx) => {
    const label = `Card #${idx + 1}`;
    if (!entry || typeof entry !== 'object') {
      errors.push(`${label}: must be an object.`);
      return;
    }
    const c = entry as Record<string, unknown>;
    const bullets = Array.isArray(c.bullets)
      ? c.bullets.map((b) => String(b ?? '').trim()).filter(Boolean).slice(0, 8)
      : undefined;
    const rawPoint = String(c.point ?? c.keyPoint ?? c.content ?? '').trim();
    const point = rawPoint || (bullets && bullets.length > 0 ? bullets.join(' · ') : '');
    if (!point) {
      errors.push(`${label}: requires non-empty "point" (or alias "keyPoint" / "content").`);
      return;
    }
    const id = String(c.id ?? '').trim() || `keypoint-${Date.now()}-${idx}`;
    if (seen.has(id)) {
      errors.push(`${label}: duplicate ID "${id}" inside this import file.`);
      return;
    }
    seen.add(id);
    if (existingIds.has(id)) duplicateIds.push(id);

    items.push({
      id,
      chapter: String(c.chapter ?? 'Unsorted').trim() || 'Unsorted',
      topic: String(c.topic ?? 'General').trim() || 'General',
      point,
      cardKind: c.cardKind === 'gist' ? 'gist' : 'keypoint',
      ...(bullets && bullets.length > 0 ? { bullets } : {}),
      reviewedAt: null,
      updatedAt: ts,
    });
  });

  return { items, errors, duplicateIds };
}
