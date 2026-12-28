# Osmosis — Backlog & Deferred Stages

Items intentionally deferred from the current build so they are tracked cleanly for later implementation.

## 1. Empirical FSRS Weight Fitting & Review Outcome Logging
- **Current state**: Engine uses hand-tuned FSRS-inspired global constants (audited and hardened in `src/core/engine.ts` with 28/28 passing tests).
- **Next steps**:
  - Start with published FSRS global default parameters as a neutral baseline (rather than arbitrary hand-tuned multipliers) once ready to migrate to the full 17/19-parameter FSRS formulation.
  - Append clean, anonymized review outcome logs (`timestamp`, `item_or_concept_id`, `elapsed_days`, `predicted_R`, `grade`, `confidence`, `latency_log_ratio`, `switched_answer`, `used_blind_recall`, `mode`).
  - Run offline/batch parameter fitting (e.g., Python `fsrs-optimizer` or L-BFGS / gradient descent minimizing binary log-loss with L2 regularization toward the global prior) once enough real reviews exist (typically **>= 500–1,000+ reviews per user** for personal tuning, or aggregated across users for a better global prior).
  - Do **not** let a small-sample client auto-fit aggressively on its own (risk of overfitting noise and producing wild intervals); validate with chronological train/test splits and blend toward global defaults via shrinkage/regularization.

## 2. "Ask AI" Tutor Backend (StudyView)
- **Current state**: StudyView includes a placeholder **Ask AI** button and modal after revealing an answer; zero LLM calls are wired yet.
- **Next steps**:
  - Decide pricing/quota model (prepaid micro-credits vs. bounded daily allowance vs. BYO prompt copy).
  - Add a server-side endpoint (`POST /api/v1/study/ask-ai`) grounded strictly in the question stem, options, user's wrong choice, explanation, and linked source citation excerpt.
  - Keep `GEMINI_API_KEY` strictly server-side with rate limits and per-call credit reservation/refund if applicable.

## 3. Cloudflare R2 / S3 Storage Adapter
- **Current state**: `LocalDiskObjectStore` handles PDFs, figure crops, and beta screenshots on disk (`DATA_DIR/assets`). `R2ObjectStore` in `server/objectStore.ts` is a stub slot waiting for a live client.
- **Next steps**:
  - Install `@aws-sdk/client-s3` (and `@aws-sdk/s3-request-presigner` if issuing signed URLs).
  - Implement `put`, `get`, `getStream`, and `delete` in `R2ObjectStore` and test with `STORAGE_BACKEND=r2` + `R2_*` env vars.

## 4. Production Credentials & External Services
- **Current state**: Server endpoints, webhook verification, atomic credit ledger, mailer abstraction, and ingestion worker are implemented and covered by integration tests with mocks.
- **Next steps** (set in deployment environment, never in client UI or repo):
  - `GEMINI_API_KEY` (and optional `MODEL_CONFIG` overrides for PDF ingestion & AI FRQ grading).
  - `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, and live one-time credit pack Price IDs (benchmark worst-case 800-page STEM PDF costs before locking prices).
  - SMTP credentials (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`) for password reset & email verification.
  - `ADMIN_EMAILS` allowlist for Beta Feedback Inbox admin access.

## 5. Full Offline Support (PWA / Service Worker) — Implemented
- **Implemented**:
  - Web App Manifest (`manifest.webmanifest`) + SVG, `favicon.ico`, `apple-touch-icon.png` (180×180), `pwa-192x192.png`, `pwa-512x512.png`, and padded `pwa-maskable-512x512.png` icons + in-app install prompt (`PWAInstallButton` with iOS Safari instructions modal).
  - Service Worker via `vite-plugin-pwa` / Workbox precaching the compiled JS/CSS/HTML/SVG/PNG app shell (excluding unused legacy assets and `/api/*` routes) with Google Fonts runtime caching and update prompts.
  - Persistent offline cloud mirror + cached user profile + dirty workspace tracking in IndexedDB, cross-tab LWW conflict-resolution sync via `BroadcastChannel` (`localStorage` fallback), reconnect delta push/pull (`POST /api/v1/sync/push` + `GET /api/v1/sync/pull` extended with `card` and `frq` entities), floating `OfflineSyncIndicator`, TopBar/Sidebar offline states, and Settings **Offline & app install** panel.

## 6. Architecture & Distribution (Future)
- **Marketing site**: Separate repo/project on root domain (`osmosis.com`); host the stateful app on a subdomain (`learn.osmosis.com`).
- **Desktop packaging**: Wrap the existing Vite static build with **Tauri v2** (Windows / macOS / Linux) pointing at the hosted API for accounts/AI/billing while keeping local-first guest storage intact.

## 7. Naming Cleanup Follow-Up (Optional)
- Internal enum values in `ScopeImportance` remain `'core' | 'glue' | 'skip'` for database/sync compatibility while all UI labels now display **Focus / Light / Hidden**. If doing a breaking schema v2 migration later, internal keys can be renamed in one pass.
