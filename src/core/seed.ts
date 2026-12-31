import type { FrqPrompt, KeyPointCard, Question, QuestionProgress } from './types';

export const DEMO_CHAPTER = 'Osmosis Basics';
export const DEMO_TOPIC = 'How Osmosis works';
export const DEMO_Q_EASY_ID = 'osmosis-demo-01';
export const DEMO_Q_WRONG_ID = 'osmosis-demo-02';
export const DEMO_Q_TYPO_ID = 'osmosis-demo-03';
export const DEMO_CITATION_DOC_ID = 'osmosis-handbook-demo';

export function createInitialProgress(): QuestionProgress {
  return {
    stage: 'unseen',
    stability: 0,
    difficulty: 5.0,
    reps: 0,
    lapses: 0,
    consecutiveCorrect: 0,
    seen: 0,
    correctCount: 0,
    attemptCount: 0,
    lastReviewedAt: null,
    dueAt: null,
    lastVariantIndex: -2,
    avgActiveSeconds: 0,
    totalActiveSeconds: 0,
    firstSeenAt: null,
    firstMasteredAt: null,
    attemptsToMastery: null,
    secondsToMastery: null,
    recoveredFlag: false,
    leechFlag: false,
    leechAcknowledged: false,
    lastConfidence: null,
    highConfMisses: 0,
    lastLatencyRatio: null,
    normalizedWordCount: 0,
  };
}

export const RAW_SEED_QUESTIONS = [
  {
    id: DEMO_Q_EASY_ID,
    chapter: DEMO_CHAPTER,
    topic: DEMO_TOPIC,
    keywords: ['spaced repetition', 'scheduling'],
    question: 'What happens when you answer a question correctly in Osmosis?',
    options: [
      'It gets deleted forever',
      'It is scheduled further out so you review it right before forgetting',
      'You must repeat it ten times in a row',
      'It gets locked until next year',
    ],
    optionExplanations: [
      'Nothing is deleted—you keep mastered material ready for refresh.',
      'Correct! Each right answer widens the gap until your next review.',
      'Spaced repetition replaces brute cramming with short, timed reviews.',
      'Intervals grow gradually based on your recall history, not an arbitrary lock.',
    ],
    answer: 1,
    explanation:
      'Every correct answer expands the review interval so you spend time on weak spots instead of repeating what you already know.',
    variants: [
      {
        question: 'When you get a question right in Osmosis, how does your schedule change?',
        options: [
          'The next review moves closer',
          'The next review moves further out',
          'The question disappears from your bank',
          'It resets your streak',
        ],
        answer: 1,
      },
    ],
  },
  {
    id: DEMO_Q_WRONG_ID,
    chapter: DEMO_CHAPTER,
    topic: DEMO_TOPIC,
    keywords: ['fsrs', 'review tools', 'sources'],
    question:
      'Which invented constant does Osmosis apply on a 3rd lapse when your recall target is set to 91%?',
    options: [
      'α = 0.618 (Golden Decay)',
      'β = 1.414 (Root Scaling)',
      'γ = 2.718 (Euler Drift)',
      'δ = 3.141 (Circular Reset)',
    ],
    answer: 0,
    explanation:
      'Trick question! Osmosis does not use made-up constants like these. When you miss a tough question, use the Key-Point Card, Explain (AI), or Source buttons below to understand the concept right in place.',
    citation: {
      documentId: DEMO_CITATION_DOC_ID,
      chapterId: 'ch-1',
      pageNum: 4,
      figureId: '1.2',
      excerpt:
        'Osmosis schedules reviews dynamically from your real recall history—stability grows after successful passes and resets gently after misses. Whenever a question trips you up, open the linked Source page to read the exact passage, skim the Key-Point Card for the takeaway, or open Explain for an AI walkthrough.',
      verified: true,
    },
    variants: [],
  },
  {
    id: DEMO_Q_TYPO_ID,
    chapter: DEMO_CHAPTER,
    topic: DEMO_TOPIC,
    keywords: ['edit', 'shortcuts', 'flag'],
    question: 'Which keyboard shortcut lets you edit a question right after the answer is revealed?',
    options: [
      'Press Z',
      'Press E',
      'Press P for panceake',
      'Restart your computer',
    ],
    answer: 2,
    explanation:
      'Spot the mistake? This demo question has a spelling typo ("panceake") and the wrong answer key selected! Use Flag to mark it for review, then click Edit to fix the spelling and choose "Press E" as the correct answer.',
    variants: [],
  },
  {
    id: 'osmosis-04',
    chapter: DEMO_CHAPTER,
    topic: 'Mastering your pace',
    keywords: ['exam date', 'buffer', 'daily goal'],
    question: 'When you set an exam date in Osmosis, how is your daily goal calculated?',
    options: [
      'All remaining reviews are divided to finish 1 week before the exam',
      'Every question is due on the morning of the exam',
      'It ignores your passes-to-master setting',
      'It schedules only 1 question per day',
    ],
    answer: 0,
    explanation:
      'Osmosis leaves a 7-day buffer before test day so you finish learning early and spend the final week doing calm, high-confidence review.',
    variants: [],
  },
  {
    id: 'osmosis-05',
    chapter: DEMO_CHAPTER,
    topic: 'Mastering your pace',
    keywords: ['passes', 'mastery'],
    question: 'What is the difference between 1-pass and 2-pass mastery?',
    options: [
      '1 pass hides explanations permanently',
      '2 passes require two correct reviews before marking a question Mastered',
      '2 passes double your question bank size',
      '1 pass disables spaced repetition',
    ],
    answer: 1,
    explanation:
      'Setting 2 passes helps prevent lucky guesses from marking a concept as mastered too early; 1 pass is faster for familiar review.',
    variants: [],
  },
  {
    id: 'osmosis-06',
    chapter: DEMO_CHAPTER,
    topic: 'Mastering your pace',
    keywords: ['flag', 'review'],
    question: 'What does flagging a question during a study session do?',
    options: [
      'Deletes the question from your bank',
      'Marks it for review so you can quickly find and revisit it later',
      'Shares it publicly with everyone',
      'Spends AI credits',
    ],
    answer: 1,
    explanation:
      'Flagging simply bookmarks a question for later review in your Question Bank—use Edit whenever you want to change wording or answer keys.',
    variants: [],
  },
];

export const RAW_SEED_CARDS = [
  {
    id: 'osmosis-card-basics',
    chapter: DEMO_CHAPTER,
    topic: DEMO_TOPIC,
    point:
      'Right answers push the next review further out; misses bring it back sooner so you only drill what needs work. When stuck, open the Key-Point Card for the big picture, tap Explain (AI) for a breakdown, or jump straight to the linked Source page. Use Flag to bookmark a question for later review, and Edit (E) to fix typos or wrong keys anytime.',
    bullets: [
      'Spaced repetition expands intervals on correct answers and shortens them on misses.',
      'Missed a tricky question? Open Card, Explain (AI), or Source right under the feedback.',
      'Flag marks a question to review later; Edit (E) fixes typos and wrong answer keys.',
    ],
  },
  {
    id: 'osmosis-card-pacing',
    chapter: DEMO_CHAPTER,
    topic: 'Mastering your pace',
    point:
      'Add an exam date to unlock a daily goal progress bar on your Overview hero. Osmosis divides remaining passes so you finish the entire bank 1 full week before test day. Choose 1 pass for quick review or 2+ passes to filter out lucky guesses.',
    bullets: [
      'Exam dates reserve a 7-day buffer before test day.',
      '1 pass = fast refresh · 2 passes = balanced mastery · 3+ passes = strict exam prep.',
      'Question Bank stores all MCQs, FRQs, Cards, and Flagged items in one place.',
    ],
  },
];

export function buildSeedQuestions(): Question[] {
  const ts = new Date().toISOString();
  return RAW_SEED_QUESTIONS.map((q) => ({
    ...q,
    variants: q.variants.map((v) => ({ ...v, options: [...v.options] })),
    options: [...q.options],
    optionExplanations: q.optionExplanations ? [...q.optionExplanations] : undefined,
    keywords: [...q.keywords],
    citation: q.citation ? { ...q.citation } : undefined,
    progress: createInitialProgress(),
    updatedAt: ts,
  }));
}

export function buildSeedCards(): KeyPointCard[] {
  const ts = new Date().toISOString();
  return RAW_SEED_CARDS.map((c) => ({
    ...c,
    bullets: c.bullets ? [...c.bullets] : undefined,
    reviewedAt: null,
    updatedAt: ts,
  }));
}

export const RAW_SEED_FRQS: Array<Omit<FrqPrompt, 'attempts' | 'updatedAt'>> = [
  {
    id: 'osmosis-frq-01',
    conceptId: 'osmosis-basics:how-osmosis-works',
    chapter: DEMO_CHAPTER,
    topic: DEMO_TOPIC,
    prompt: 'Explain why spaced repetition beats cramming the night before an exam.',
    rubricClaims: [
      { id: 'c1', label: 'Reviewing right before forgetting strengthens recall intervals.', weight: 1, conceptId: 'osmosis-basics:how-osmosis-works' },
      { id: 'c2', label: 'Spends less time repeating material you already know.', weight: 1, conceptId: 'osmosis-basics:how-osmosis-works' },
    ],
    sampleAnswer:
      'Reviewing a concept right before you forget it reinforces retrieval and pushes the next review further out, so you retain more while spending less time repeating easy questions.',
  },
  {
    id: 'osmosis-frq-02',
    conceptId: 'osmosis-basics:mastering-your-pace',
    chapter: DEMO_CHAPTER,
    topic: 'Mastering your pace',
    prompt: 'Why does Osmosis divide your daily goal to finish 1 week before your exam date?',
    rubricClaims: [
      { id: 'c1', label: 'Leaves a 7-day buffer for final review and consolidation before test day.', weight: 1, conceptId: 'osmosis-basics:mastering-your-pace' },
    ],
    sampleAnswer:
      'Finishing new material 1 week before the exam leaves a calm buffer week to revisit weak spots and consolidate memory without last-minute cramming.',
  },
];

export function buildSeedFrqs(): FrqPrompt[] {
  const ts = new Date().toISOString();
  return RAW_SEED_FRQS.map((f) => ({
    ...f,
    rubricClaims: f.rubricClaims.map((c) => ({ ...c })),
    attempts: [],
    updatedAt: ts,
  }));
}

export const QUESTION_AUTHORING_SCHEMA = {
  formatVersion: 2,
  description:
    'One object represents one testable idea. Variants are alternate phrasings of the same idea; at most one version is shown per run.',
  fields: {
    id: 'string, unique stable identifier',
    chapter: 'string, grouping label',
    topic: 'string, BROAD reusable topic (aim for 10-20+ questions per topic; use the chapter name or "General" if too small to split)',
    keywords: 'string[], 2-5 concise lowercase terms',
    question: 'string',
    options: 'string[], at least 2 choices (4 recommended)',
    answer: 'integer, zero-based index into options',
    explanation: 'string',
    variants: 'array of { question, options, answer, explanation? }',
  },
  example: RAW_SEED_QUESTIONS[0],
};

export const FLASHCARD_AUTHORING_SCHEMA = {
  formatVersion: 1,
  description:
    'One-sided topic preview cards grounded in your question bank. Import accepts top-level array or { cards: [...] }.',
  fields: {
    id: 'string, unique stable identifier',
    chapter: 'string, matching exact question bank chapter',
    topic: 'string, matching exact question bank topic',
    point: 'string (aliases keyPoint and content are also accepted on import)',
  },
  example: RAW_SEED_CARDS[0],
};
