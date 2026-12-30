import type { FrqPrompt, KeyPointCard, Question, QuestionProgress } from './types';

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
    id: 'bio-01',
    chapter: 'Cell biology',
    topic: 'Membranes',
    keywords: ['osmosis', 'transport'],
    question: 'A red blood cell is placed in a strongly hypotonic solution. What happens next?',
    options: [
      'It loses water and shrinks',
      'It gains water and may lyse',
      'There is no net water movement',
      'It actively pumps water out',
    ],
    answer: 1,
    explanation:
      'Water moves by osmosis toward the higher solute concentration inside the cell, causing it to swell.',
    variants: [
      {
        question: 'Which way does water move when a cell is placed in a hypotonic solution?',
        options: [
          'Out of the cell',
          'Into the cell',
          'Equally in both directions',
          'Water does not cross the membrane',
        ],
        answer: 1,
      },
    ],
  },
  {
    id: 'bio-02',
    chapter: 'Cell biology',
    topic: 'Membranes',
    keywords: ['diffusion', 'gradient'],
    question: 'What is the net direction of diffusion for a molecule across a membrane?',
    options: [
      'From low to high concentration, using ATP',
      'From high to low concentration',
      'Only into the cell',
      'Toward the region with fewer molecules',
    ],
    answer: 1,
    explanation: 'Diffusion is passive net movement down a concentration gradient.',
    variants: [],
  },
  {
    id: 'bio-03',
    chapter: 'Cell biology',
    topic: 'Membranes',
    keywords: ['active transport', 'ATP'],
    question: 'A transporter moves ions against their electrochemical gradient. What must it generally use?',
    options: [
      'ATP or a coupled gradient',
      'Simple diffusion',
      'Osmosis',
      'No energy source',
    ],
    answer: 0,
    explanation:
      'Moving against a gradient requires energy, directly from ATP or indirectly through coupled transport.',
    variants: [],
  },
  {
    id: 'bio-04',
    chapter: 'Cell biology',
    topic: 'Membranes',
    keywords: ['membrane', 'phospholipid'],
    question: 'Why do phospholipids form a bilayer in water?',
    options: [
      'Their heads and tails are both hydrophilic',
      'Hydrophilic heads face water while hydrophobic tails avoid it',
      'ATP pulls them into two layers',
      'Their tails dissolve in water',
    ],
    answer: 1,
    explanation:
      'Amphipathic phospholipids arrange with polar heads facing aqueous environments and nonpolar tails tucked inside.',
    variants: [],
  },
  {
    id: 'bio-05',
    chapter: 'Cell biology',
    topic: 'Energy',
    keywords: ['ATP', 'hydrolysis'],
    question: 'What is the immediate result of ATP hydrolysis in many cellular reactions?',
    options: [
      'Energy is released and a phosphate may be transferred',
      'Oxygen is produced',
      'Glucose is synthesized',
      'The reaction becomes impossible',
    ],
    answer: 0,
    explanation:
      'Hydrolysis of ATP to ADP and phosphate is coupled to energetically unfavorable cellular work.',
    variants: [],
  },
  {
    id: 'bio-06',
    chapter: 'Cell biology',
    topic: 'Energy',
    keywords: ['mitochondria', 'respiration'],
    question: 'In eukaryotic cells, where is most oxidative phosphorylation carried out?',
    options: ['Cytosol', 'Mitochondrial inner membrane', 'Nucleus', 'Golgi apparatus'],
    answer: 1,
    explanation:
      'The electron transport chain and ATP synthase are embedded in the inner mitochondrial membrane.',
    variants: [],
  },
  {
    id: 'bio-07',
    chapter: 'Cell biology',
    topic: 'Energy',
    keywords: ['enzymes', 'activation energy'],
    question: 'How does an enzyme typically speed up a reaction?',
    options: [
      'Raises the reaction temperature',
      'Lowers activation energy',
      'Changes the reaction equilibrium',
      'Adds energy to the products',
    ],
    answer: 1,
    explanation:
      'Enzymes stabilize the transition state, lowering activation energy without changing equilibrium.',
    variants: [],
  },
  {
    id: 'bio-08',
    chapter: 'Cell biology',
    topic: 'Genetics',
    keywords: ['DNA', 'replication'],
    question: 'DNA replication is called semiconservative because each daughter molecule contains…',
    options: [
      'Two newly made strands',
      'One parental and one new strand',
      'Only parental DNA',
      'A mix of RNA and protein',
    ],
    answer: 1,
    explanation:
      'Each daughter double helix inherits one original template strand paired with one newly synthesized strand.',
    variants: [],
  },
  {
    id: 'bio-09',
    chapter: 'Cell biology',
    topic: 'Genetics',
    keywords: ['transcription', 'RNA'],
    question: 'During transcription, RNA polymerase reads which DNA strand to build an RNA transcript?',
    options: [
      'The template strand',
      'The coding strand only',
      'Both strands simultaneously',
      'A strand chosen at random',
    ],
    answer: 0,
    explanation:
      'RNA polymerase reads the template strand in the 3′ to 5′ direction and synthesizes RNA 5′ to 3′.',
    variants: [],
  },
  {
    id: 'bio-10',
    chapter: 'Cell biology',
    topic: 'Genetics',
    keywords: ['translation', 'ribosome'],
    question: 'Where does a ribosome read mRNA codons to assemble a polypeptide?',
    options: [
      'During translation',
      'During DNA replication',
      'During transcription',
      'During splicing',
    ],
    answer: 0,
    explanation:
      'Translation uses the mRNA sequence at a ribosome to direct amino acid assembly.',
    variants: [],
  },
  {
    id: 'bio-11',
    chapter: 'Cell biology',
    topic: 'Evolution',
    keywords: ['natural selection', 'fitness'],
    question: 'Natural selection directly changes which feature of a population over generations?',
    options: [
      'Allele frequencies associated with reproductive success',
      'The needs of individual organisms',
      'Every trait equally',
      'The mutation rate on demand',
    ],
    answer: 0,
    explanation:
      'Heritable variants that lead to different reproductive success change in frequency across generations.',
    variants: [],
  },
  {
    id: 'bio-12',
    chapter: 'Cell biology',
    topic: 'Evolution',
    keywords: ['genetic drift', 'population'],
    question: 'Genetic drift has the strongest effect on allele frequencies in which population?',
    options: [
      'Very large population',
      'Small population',
      'Population with no reproduction',
      'Any population equally',
    ],
    answer: 1,
    explanation: 'Random sampling effects are proportionally stronger in small populations.',
    variants: [],
  },
];

// One-sided topic preview cards grounded strictly in the 12 starter questions & explanations
export const RAW_SEED_CARDS = [
  {
    id: 'bio-card-membranes',
    chapter: 'Cell biology',
    topic: 'Membranes',
    point:
      'Amphipathic phospholipids form a bilayer with polar heads facing water and nonpolar tails tucked inside. Passive diffusion moves molecules down their concentration gradient without energy, while osmosis pulls water toward higher solute concentration—causing red blood cells to swell and potentially lyse in hypotonic solutions. Moving ions against an electrochemical gradient requires active transport fueled directly by ATP or indirectly by a coupled gradient.',
  },
  {
    id: 'bio-card-energy',
    chapter: 'Cell biology',
    topic: 'Energy',
    point:
      'ATP hydrolysis breaks ATP into ADP and phosphate to release energy for unfavorable cellular work. In eukaryotic cells, most oxidative phosphorylation occurs along the inner mitochondrial membrane via the electron transport chain and ATP synthase. Enzymes accelerate reactions by stabilizing the transition state to lower activation energy, without altering reaction equilibrium.',
  },
  {
    id: 'bio-card-genetics',
    chapter: 'Cell biology',
    topic: 'Genetics',
    point:
      'DNA replication is semiconservative: each daughter helix keeps one parental template strand paired with one newly synthesized strand. During transcription, RNA polymerase reads the DNA template strand 3′ to 5′ to build RNA 5′ to 3′. During translation, ribosomes read mRNA codons to assemble polypeptides.',
  },
  {
    id: 'bio-card-evolution',
    chapter: 'Cell biology',
    topic: 'Evolution',
    point:
      'Natural selection directly shifts allele frequencies tied to heritable differences in reproductive success across generations. Genetic drift reflects random sampling effects and acts most strongly on allele frequencies in small populations.',
  },
];

export function buildSeedQuestions(): Question[] {
  const ts = new Date().toISOString();
  return RAW_SEED_QUESTIONS.map((q) => ({
    ...q,
    variants: q.variants.map((v) => ({ ...v, options: [...v.options] })),
    options: [...q.options],
    keywords: [...q.keywords],
    progress: createInitialProgress(),
    updatedAt: ts,
  }));
}

export function buildSeedCards(): KeyPointCard[] {
  const ts = new Date().toISOString();
  return RAW_SEED_CARDS.map((c) => ({
    ...c,
    reviewedAt: null,
    updatedAt: ts,
  }));
}

export const RAW_SEED_FRQS: Array<Omit<FrqPrompt, 'attempts' | 'updatedAt'>> = [
  {
    id: 'bio-frq-01',
    conceptId: 'cell-biology:membranes',
    chapter: 'Cell biology',
    topic: 'Membranes',
    prompt: 'A red blood cell placed in a _____ solution gains water by osmosis and may lyse.',
    rubricClaims: [
      { id: 'c1', label: 'Identifies the solution as hypotonic.', weight: 1, conceptId: 'cell-biology:membranes' },
    ],
    sampleAnswer: 'hypotonic',
  },
  {
    id: 'bio-frq-02',
    conceptId: 'cell-biology:energy',
    chapter: 'Cell biology',
    topic: 'Energy',
    prompt: 'How do enzymes speed up a chemical reaction without changing its equilibrium?',
    rubricClaims: [
      { id: 'c1', label: 'States enzymes lower the activation energy.', weight: 1, conceptId: 'cell-biology:energy' },
      { id: 'c2', label: 'Mentions transition-state stabilization or leaving free energy change unchanged.', weight: 1, conceptId: 'cell-biology:energy' },
    ],
    sampleAnswer:
      'Enzymes stabilize the transition state, lowering the activation energy barrier so the reaction proceeds faster while leaving the equilibrium unchanged.',
  },
  {
    id: 'bio-frq-03',
    conceptId: 'cell-biology:genetics',
    chapter: 'Cell biology',
    topic: 'Genetics',
    prompt: 'Why is DNA replication described as semiconservative?',
    rubricClaims: [
      { id: 'c1', label: 'Each daughter DNA molecule has one original (parental) template strand.', weight: 1, conceptId: 'cell-biology:genetics' },
      { id: 'c2', label: 'Each daughter DNA molecule has one newly synthesized strand.', weight: 1, conceptId: 'cell-biology:genetics' },
    ],
    sampleAnswer:
      'Each daughter double helix inherits one original parental template strand paired with one newly synthesized strand.',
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
