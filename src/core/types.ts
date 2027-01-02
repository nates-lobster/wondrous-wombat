export type MasteryStage = 'unseen' | 'learning' | 'consolidating' | 'mastered' | 'due';
export type StrictnessPresetId = 'standard' | 'strict' | 'refresh';
export type ConfidenceLevel = 'guess' | 'unsure' | 'sure';
export type ThemeMode = 'light' | 'dark' | 'system';
export type TabletDockPosition = 'left' | 'center' | 'right';
export type RunMode = 'targeted' | 'comprehensive' | 'timeboxed';
export type RunCountOption = 5 | 10 | 20 | 50 | 'all';
export type ScopeImportance = 'core' | 'glue' | 'skip';
export type UserRole = 'user' | 'admin';
export type UserAccountStatus = 'active' | 'suspended' | 'banned';
export type CardKind = 'keypoint' | 'gist';
export type QuestionOrigin = 'manual' | 'import' | 'ai';
export type StudyContentMode = 'cards' | 'mcq' | 'frq';
export type AppView =
  | 'dashboard'
  | 'study'
  | 'frq'
  | 'library'
  | 'marketplace'
  | 'flashcards'
  | 'statistics'
  | 'settings'
  | 'admin';

export type SyncStatus = 'local' | 'syncing' | 'synced' | 'offline';

export interface SourceCitation {
  documentId?: string;
  chapterId?: string;
  pageNum?: number;
  figureId?: string;
  bbox?: [number, number, number, number]; // [x, y, w, h] normalized 0..1
  assetId?: string | null;
  excerpt?: string;
  verified?: boolean;
}

export interface QuestionVariant {
  question: string;
  options: string[];
  optionExplanations?: string[];
  answer: number;
  explanation?: string;
}

export interface QuestionOverride {
  questionId: string;
  variantIndex: number; // -1 parent, 0..N variant
  question?: string;
  options?: string[];
  answer?: number;
  explanation?: string;
  citation?: SourceCitation;
  note?: string;
  flagReason?: 'ambiguous' | 'wrong_key' | 'typo' | 'out_of_scope' | 'other' | null;
  flagged?: boolean;
  status: 'active' | 'resolved';
  updatedAt: string;
}

export interface QuestionProgress {
  stage: MasteryStage;
  stability: number; // days until retrievability drops to 90%
  difficulty: number; // 1.0 - 10.0
  reps: number;
  lapses: number;
  consecutiveCorrect: number;
  seen: number;
  correctCount: number;
  attemptCount: number;
  lastReviewedAt: string | null; // UTC ISO
  dueAt: string | null; // UTC ISO
  lastVariantIndex: number; // -1 = parent, 0..N = variant index
  avgActiveSeconds: number;
  totalActiveSeconds: number;
  firstSeenAt: string | null;
  firstMasteredAt: string | null;
  attemptsToMastery: number | null;
  secondsToMastery: number | null;
  recoveredFlag: boolean;
  leechFlag: boolean;
  leechAcknowledged: boolean;
  lastConfidence: ConfidenceLevel | null;
  highConfMisses: number;
  lastLatencyRatio: number | null;
  normalizedWordCount: number;
}

export interface ConceptMasteryRecord {
  conceptId: string;
  chapter: string;
  topic: string;
  stability: number;
  difficulty: number;
  retrievabilityCache: number;
  reps: number;
  lapses: number;
  highConfMisses: number;
  cueDependenceScore: number;
  avgLatencyLogRatio: number;
  lastReviewedAt: string | null;
  dueAt: string | null;
  updatedAt: string;
}

export interface TopicMetaEntry {
  scopeKey: string; // chapter name or topicCompositeKey(chapter, topic)
  scopeLevel: 'chapter' | 'topic';
  importance: ScopeImportance;
  updatedAt: string;
}

export interface FrqRubricClaim {
  id: string;
  label: string;
  weight: number;
  conceptId: string;
}

export interface FrqAttempt {
  id: string;
  createdAt: string;
  responseText: string;
  mode: 'self' | 'ai';
  earnedWeight: number;
  totalWeight: number;
  claimResults: Array<{
    claimId: string;
    met: boolean;
    probability?: number;
    confidence?: number;
  }>;
}

export interface FrqPrompt {
  id: string;
  conceptId: string;
  chapter: string;
  topic: string;
  prompt: string;
  rubricClaims: FrqRubricClaim[];
  citation?: SourceCitation;
  sampleAnswer: string;
  attempts: FrqAttempt[];
  updatedAt: string;
}

export interface Question {
  id: string;
  conceptId?: string;
  chapter: string;
  topic: string;
  keywords: string[];
  question: string;
  options: string[];
  optionExplanations?: string[];
  answer: number;
  explanation: string;
  citation?: SourceCitation;
  origin?: QuestionOrigin;
  variants: QuestionVariant[];
  progress: QuestionProgress;
  updatedAt: string;
}

export interface KeyPointCard {
  id: string;
  conceptId?: string;
  chapter: string;
  topic: string;
  point: string;
  cardKind?: CardKind;
  bullets?: string[];
  citation?: SourceCitation;
  reviewedAt: string | null;
  updatedAt: string;
}

export interface StudySessionScope {
  chapters: string[];
  topic: string;
}

export interface StudySession {
  id: string;
  completedAt: string; // UTC ISO
  localDateKey: string; // YYYY-MM-DD in local timezone
  mode: string;
  scope: StudySessionScope;
  presetUsed: StrictnessPresetId;
  totalCount: number;
  correctCount: number;
  activeDurationMs: number;
  confidenceSummary: Partial<Record<ConfidenceLevel, number>>;
}

export interface CheckpointTopic {
  chapter: string;
  topic: string;
  total: number;
  unseen: number;
  learning: number;
  consolidating: number;
  mastered: number;
  due: number;
  avgRetrievability: number;
  avgDifficulty: number;
  leechCount: number;
  deltaMastered: number | null;
  deltaRetrievability: number | null;
}

export interface Checkpoint {
  id: string;
  createdAt: string;
  kind: 'quiz' | 'manual' | 'legacy';
  total: number;
  mastered: number;
  exposed: number;
  masteryPct: number;
  masteredDelta: number | null;
  sessionSummary: {
    focus: string;
    totalCount: number;
    correctCount: number;
    activeDurationMs: number;
  } | null;
  topics: CheckpointTopic[];
}

export interface RecoveryEvent {
  id: string;
  createdAt: string;
  recoveredCount: number;
  estimatedMs: number;
  topics: Array<{ chapter: string; topic: string; count: number }>;
}

export interface RunPreset {
  id: string;
  name: string;
  mode: RunMode;
  count: RunCountOption;
  timed: boolean;
  minutes: number;
  chapters: string[];
  topic: string;
  strictnessPreset?: StrictnessPresetId;
}

export interface StrictnessConfig {
  id: StrictnessPresetId;
  label: string;
  description: string;
  targetRetention: number; // 0.70 - 0.98
  passesToMaster: number; // 1 - 4
  requireHighConfidence: boolean;
  leechThreshold: number; // lapses before leech flag
  intervalScale: number; // multiplier on FSRS stability growth
}

export interface WorkspaceSettings {
  defaultCount: RunCountOption;
  strictnessPreset: StrictnessPresetId;
  targetRetentionOverride: number | null;
  passesToMasterOverride: number | null;
  leechThresholdOverride: number | null;
  confidenceEnabled: boolean;
  shuffleOptions: boolean;
  rotateVariants: boolean;
  idleTimeoutSec: number;
  knownMixPct: number; // 0 - 50% mastered review slots
  targetExamDate?: string | null; // ISO YYYY-MM-DD
  examDate?: string | null; // alias kept in sync with targetExamDate
  baselineWpm?: number; // reading speed baseline (default 220 WPM)
  smartConfidenceFade?: boolean; // default true
  blindRecallDefault?: boolean; // default false
  frqEnabled?: boolean; // default true
  questionFormat?: 'both' | 'mcq' | 'frq'; // default 'both'
  enabledModes?: StudyContentMode[]; // ordered opinionated workspace modes: subset of ['cards', 'mcq', 'frq']
  accentColor?: string | null; // optional per-workspace accent hex
  chapterOrder?: string[]; // user-defined chapter display order
  emptyChapters?: string[]; // explicitly created chapters that currently have zero items
  packOrigin?: WorkspacePackOrigin; // tracks whether the user generated this workspace vs cloned/imported it
}

export type WorkspacePackOrigin = 'created' | 'library' | 'shared_link' | 'imported';

export interface ActiveRunItem {
  questionId: string;
  variantIndex: number; // -1 = parent
  optionOrder: number[];
  question: string;
  options: string[];
  optionExplanations?: string[];
  answer: number;
  explanation: string;
  citation?: SourceCitation;
}

export interface ActiveRunResult {
  questionId: string;
  chapter: string;
  topic: string;
  correct: boolean;
  activeSeconds: number;
  latencyLogRatio?: number;
  usedBlindRecall?: boolean;
  selectedIndex: number;
  firstSelectedIndex?: number;
  answerSwitches?: number;
  switchedAnswer?: boolean;
  confidence: ConfidenceLevel | null;
  triggeredLeech: boolean;
}

export interface DraftSession {
  id: string;
  mode: RunMode;
  label: string;
  scope: StudySessionScope;
  presetUsed: StrictnessPresetId;
  timed: boolean;
  timeboxed: boolean;
  timeLimitMs: number;
  remainingMs: number;
  startedAt: string;
  cursor: number;
  items: ActiveRunItem[];
  results: ActiveRunResult[];
  activeDurationMs: number;
  blindRecall?: boolean;
}

export interface Workspace {
  id: string;
  name: string;
  settings: WorkspaceSettings;
  presets: RunPreset[];
  activeDraft: DraftSession | null;
  achievements: Record<string, string>;
  questions: Question[];
  cards: KeyPointCard[];
  sessions: StudySession[];
  checkpoints: Checkpoint[];
  recoveryEvents: RecoveryEvent[];
  conceptMastery?: Record<string, ConceptMasteryRecord>;
  topicMeta?: Record<string, TopicMetaEntry>;
  questionOverrides?: Record<string, QuestionOverride>; // key: `${questionId}::${variantIndex}`
  frqPrompts?: FrqPrompt[];
  updatedAt: string;
}

export interface UserAccount {
  id: string;
  email: string;
  displayName: string;
  themeMode: ThemeMode;
  accentColor: string;
  role: UserRole;
  isAdmin: boolean;
  status?: UserAccountStatus;
  emailVerifiedAt: string | null;
  eduEmail?: string | null;
  eduEmailVerifiedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ShareLinkInfo {
  token: string;
  title: string;
  description: string;
  questionCount: number;
  frqCount?: number;
  cardCount: number;
  chapterCount: number;
  includeFigureCrops?: boolean;
  includeProgress?: boolean;
  createdAt: string;
  revokedAt: string | null;
}

export interface SharedWorkspaceMeta {
  settings?: Partial<WorkspaceSettings>;
  topicMeta?: Workspace['topicMeta'];
  sessions?: Workspace['sessions'];
  checkpoints?: Workspace['checkpoints'];
  achievements?: Workspace['achievements'];
}

export interface SharedBankSnapshot {
  token: string;
  title: string;
  description: string;
  schemaVersion: number;
  questionCount: number;
  frqCount?: number;
  cardCount: number;
  chapterCount: number;
  includeFigureCrops?: boolean;
  includeProgress?: boolean;
  createdAt: string;
  questions: Array<Omit<Question, 'progress' | 'updatedAt'> & { progress?: Question['progress'] }>;
  cards: Array<Pick<KeyPointCard, 'id' | 'chapter' | 'topic' | 'point' | 'cardKind' | 'bullets'> & { reviewedAt?: string | null }>;
  frqPrompts?: FrqPrompt[];
  workspaceMeta?: SharedWorkspaceMeta | null;
}

export interface AchievementDef {
  id: string;
  name: string;
  detail: string;
  progress: number;
  earned: boolean;
}

export interface TopicStatsRow {
  key: string;
  chapter: string;
  topic: string;
  importance: ScopeImportance;
  total: number;
  unseen: number;
  learning: number;
  consolidating: number;
  mastered: number;
  due: number;
  onePassCount?: number;
  leechCount: number;
  avgRetrievability: number;
  avgDifficulty: number;
  avgAttemptsToMaster: number | null;
  avgActiveSeconds: number;
  estSecondsToMaster: number;
  avgSecondsToFirstMaster: number | null;
  totalLapses: number;
}

export type BetaFeedbackCategory = 'ui' | 'bug' | 'idea' | 'other';
export type BetaFeedbackStatus = 'new' | 'triaged' | 'fixed' | 'dismissed';

export interface BetaFeedbackContext {
  view: string;
  workspaceName: string;
  viewport: string;
  themeMode: string;
  route: string;
}

export interface BetaFeedbackItem {
  id: string;
  email: string;
  userId?: string | null;
  category: BetaFeedbackCategory;
  status?: BetaFeedbackStatus;
  adminNote?: string;
  message: string;
  assetId?: string | null;
  screenshotDataUrl: string | null;
  context: BetaFeedbackContext;
  createdAt: string;
}

export interface SyncMutation {
  mutationId: string;
  workspaceId: string;
  entityType:
    | 'workspace'
    | 'question'
    | 'card'
    | 'session'
    | 'checkpoint'
    | 'recovery'
    | 'concept'
    | 'override'
    | 'frq'
    | 'topic_meta';
  entityId: string;
  op: 'upsert' | 'delete';
  payload?: unknown;
  updatedAt: string;
}

export interface CreditPack {
  id: string;
  label: string;
  credits: number;
  priceUsd: number;
  badge?: string | null;
  pricePerCreditUsd?: number;
  stripePriceConfigured: boolean;
}

export interface CreditLedgerEntry {
  id: string;
  deltaMicros: number;
  reason: string;
  refType: string | null;
  refId: string | null;
  createdAt: string;
}

export interface GenerationConfig {
  includeMcq: boolean;
  mcqCount: number;
  includeFrq: boolean;
  frqCount: number;
  includeCards: boolean;
  cardCount: number;
}

export interface TokenPricingParams {
  primaryInputPer1MUsd: number;
  primaryOutputPer1MUsd: number;
  lightInputPer1MUsd: number;
  lightOutputPer1MUsd: number;
  avgTokensPerPageInput: number;
  avgTokensPerMcqOutput: number;
  avgTokensPerMcqFoilInput: number;
  avgTokensPerMcqFoilOutput: number;
  avgTokensPerFrqOutput: number;
  avgTokensPerCardOutput: number;
  avgTokensPerTopicLockInput: number;
  avgTokensPerTopicLockOutput: number;
  markupMultiplier: number;
  usdPerCredit: number;
}

export interface ItemizedQuoteBreakdown {
  pageCount: number;
  chapterCount: number;
  totalMcqs: number;
  totalFrqs: number;
  totalCards: number;
  inputTokens: number;
  outputTokens: number;
  estimatedApiCostUsd: number;
  billedUsd: number;
  creditsRequired: number;
  pagesCredits: number;
  mcqCredits: number;
  frqCredits: number;
  cardCredits: number;
}

export interface SourceDocumentSummary {
  id: string;
  assetId?: string;
  pdfUrl?: string | null;
  workspaceId: string;
  title: string;
  pageCount: number;
  billablePages?: number;
  status: string;
  mcqDensity?: number;
  tocSource?: 'bookmarks' | 'llm_composed' | 'llm_fallback' | 'draft_heuristic' | 'chunk_fallback' | 'manual' | string;
  tocConfirmed?: boolean;
  detectedPageOffset?: number;
  pagesPerSheet?: 1 | 2;
  anchorPdfPage?: number | null;
  anchorPrintedPage?: number | null;
  anchorSide?: 'left' | 'right';
  offsetVerification?: OffsetVerificationSummary | null;
  tocPagesDetected?: number[];
  generationConfig?: GenerationConfig;
  tokenPricing?: TokenPricingParams;
  itemizedQuote?: ItemizedQuoteBreakdown;
  toc: Array<{
    index?: number;
    chapterId?: string;
    title: string;
    pageStart: number;
    pageEnd: number;
    printedPage?: number | null;
    included?: boolean;
  }>;
  jobs: Array<{
    id: string;
    chapterIndex: number;
    chapterId?: string | null;
    chapterTitle: string;
    pageStart: number;
    pageEnd: number;
    stage: string;
    progressPct: number;
    errorMessage: string | null;
    creditsReserved: number;
    creditsCommitted: number;
    creditsRefunded?: number;
    questionsCreated?: number;
    cardsCreated?: number;
    frqsCreated?: number;
  }>;
  createdAt: string;
  updatedAt: string;
}

export type McqDensityOption = 50 | 100 | 150;

export interface OffsetVerificationSummary {
  offset: number;
  confidence: 'high' | 'medium' | 'low' | 'unverified';
  labelPrior: number | null;
  matchedEntries: Array<{
    title: string;
    printedPage: number;
    expectedPdfPage: number;
    matchedPdfPage: number;
    score: number;
  }>;
}

export interface ManualTocEntry {
  chapter?: string;
  title?: string;
  tocStart?: number | null;
  tocEnd?: number | null;
  pageStart?: number | null;
  pageEnd?: number | null;
  printedPage?: number | null;
  included?: boolean;
}

export interface PdfQuoteResponse {
  documentId: string;
  assetId?: string;
  pdfUrl?: string | null;
  pagesPerSheet?: 1 | 2;
  anchorPdfPage?: number | null;
  anchorPrintedPage?: number | null;
  anchorSide?: 'left' | 'right';
  title: string;
  pageCount: number;
  billablePages?: number;
  detectedPageOffset?: number;
  labelOffsetPrior?: number | null;
  offsetVerification?: OffsetVerificationSummary;
  tocPagesDetected?: number[];
  tocConfirmed?: boolean;
  draftTocCount?: number;
  estimatedVisionPages: number;
  isScannedLikely: boolean;
  tocSource?:
    | 'bookmarks'
    | 'llm_composed'
    | 'llm_fallback'
    | 'draft_heuristic'
    | 'chunk_fallback'
    | 'manual'
    | string;
  chapters: Array<{
    index: number;
    chapterId?: string;
    title: string;
    pageStart: number;
    pageEnd: number;
    printedPage?: number | null;
    included?: boolean;
    source?: 'bookmark' | 'toc' | 'llm' | 'manual';
  }>;
  mcqDensity?: McqDensityOption;
  generationConfig?: GenerationConfig;
  tokenPricing?: TokenPricingParams;
  itemizedQuote?: ItemizedQuoteBreakdown;
  densityMultiplier?: number;
  baseRateCreditsPerPage?: number;
  densityQuotes?: Record<McqDensityOption, number>;
  estimatedMcqs?: number;
  creditsRequired: number;
  balanceCredits: number;
  bypassPhraseRequired?: boolean;
  bypassPhraseConfigured?: boolean;
  trialEnabled?: boolean;
  trialEligible: boolean;
  trialPageCap: number;
  trialCoversChapter1: boolean;
  trialCh1Pages: number;
}

export interface AdminUserTelemetry {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  isAdmin: boolean;
  status: UserAccountStatus;
  statusReason?: string;
  emailVerified: boolean;
  eduEmailVerified: boolean;
  eduEmail: string | null;
  balanceCredits: number;
  creditsSpent: number;
  creditsGranted: number;
  studyDurationMs: number;
  studySessions: number;
  itemsAnswered: number;
  accuracyPct: number | null;
  workspaceCount: number;
  questionCount: number;
  cardCount: number;
  frqCount: number;
  documentCount: number;
  pdfPages: number;
  lastActiveAt: string;
  createdAt: string;
}

export interface AdminLlmTelemetryRow {
  modelId: string;
  stage: string;
  calls: number;
  promptTokens: number;
  completionTokens: number;
  reasoningTokens: number;
  imageCount: number;
  estimatedCostUsd: number;
  avgLatencyMs: number;
  lengthSplits: number;
  errorCount: number;
}

export interface AdminDailyActivity {
  date: string;
  sessions: number;
  durationMs: number;
  activeUsers: number;
}

export interface AdminEduVerificationLog {
  id: string;
  eduEmail: string;
  canonicalEduEmail: string;
  userId: string | null;
  userEmail: string;
  userDisplayName: string | null;
  accountDeleted: boolean;
  verificationMethod: string;
  creditsGranted: number;
  requestIp: string;
  verifiedAt: string;
}

export interface AdminTelemetryResponse {
  overview: {
    totalUsers: number;
    verifiedUsers: number;
    eduVerifiedUsers: number;
    eduLogsTotal?: number;
    activeUsers7d: number;
    activeUsers30d: number;
    totalCreditsBalance: number;
    totalCreditsSpent: number;
    totalCreditsPurchased: number;
    totalStudyDurationMs: number;
    totalStudySessions: number;
    totalQuestionsAnswered: number;
    totalCorrectAnswers: number;
    totalWorkspaces: number;
    totalQuestions: number;
    totalCards: number;
    totalFrqs: number;
    totalDocuments: number;
    totalPdfPages: number;
    totalIngestionJobs: number;
    doneIngestionJobs: number;
    failedIngestionJobs: number;
    totalLibrarySets: number;
    openFeedbackCount: number;
    llmTotalCalls: number;
    llmTotalTokens: number;
    llmTotalCostUsd: number;
    llmErrorCount: number;
  };
  users: AdminUserTelemetry[];
  llmStages: AdminLlmTelemetryRow[];
  recentActivity: AdminDailyActivity[];
  eduLogs?: AdminEduVerificationLog[];
}
