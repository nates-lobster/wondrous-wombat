import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type { ObjectStore } from './objectStore';

function hasColumn(db: DatabaseSync, table: string, col: string): boolean {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return rows.some((r) => r.name === col);
}

function addColumnIfMissing(db: DatabaseSync, table: string, col: string, ddl: string): void {
  if (!hasColumn(db, table, col)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${ddl}`);
  }
}

export function initSchemaAndMigrate(db: DatabaseSync): void {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      display_name TEXT NOT NULL,
      theme_mode TEXT NOT NULL DEFAULT 'dark',
      accent_color TEXT NOT NULL DEFAULT '#9d6edb',
      role TEXT NOT NULL DEFAULT 'user',
      email_verified_at_utc TEXT,
      created_at_utc TEXT NOT NULL,
      updated_at_utc TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at_utc TEXT NOT NULL,
      created_at_utc TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token_hash);

    CREATE TABLE IF NOT EXISTS auth_tokens (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      purpose TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at_utc TEXT NOT NULL,
      used_at_utc TEXT,
      created_at_utc TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_auth_tokens_user ON auth_tokens(user_id);

    CREATE TABLE IF NOT EXISTS workspaces (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      settings_json TEXT NOT NULL,
      presets_json TEXT NOT NULL DEFAULT '[]',
      active_draft_json TEXT,
      achievements_json TEXT NOT NULL DEFAULT '{}',
      updated_at_utc TEXT NOT NULL,
      deleted_at_utc TEXT,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_workspaces_user ON workspaces(user_id);

    CREATE TABLE IF NOT EXISTS questions (
      workspace_id TEXT NOT NULL,
      id TEXT NOT NULL,
      concept_id TEXT,
      chapter TEXT NOT NULL,
      topic TEXT NOT NULL,
      keywords_json TEXT NOT NULL DEFAULT '[]',
      question TEXT NOT NULL,
      options_json TEXT NOT NULL,
      answer INTEGER NOT NULL,
      explanation TEXT NOT NULL DEFAULT '',
      citation_json TEXT,
      origin TEXT NOT NULL DEFAULT 'manual',
      variants_json TEXT NOT NULL DEFAULT '[]',
      progress_json TEXT NOT NULL DEFAULT '{}',
      updated_at_utc TEXT NOT NULL,
      PRIMARY KEY (workspace_id, id),
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS cards (
      workspace_id TEXT NOT NULL,
      id TEXT NOT NULL,
      concept_id TEXT,
      chapter TEXT NOT NULL,
      topic TEXT NOT NULL,
      point TEXT NOT NULL,
      card_kind TEXT NOT NULL DEFAULT 'keypoint',
      bullets_json TEXT NOT NULL DEFAULT '[]',
      citation_json TEXT,
      reviewed_at_utc TEXT,
      updated_at_utc TEXT NOT NULL,
      PRIMARY KEY (workspace_id, id),
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS concept_mastery (
      workspace_id TEXT NOT NULL,
      concept_id TEXT NOT NULL,
      chapter TEXT NOT NULL,
      topic TEXT NOT NULL,
      stability REAL NOT NULL DEFAULT 0,
      difficulty REAL NOT NULL DEFAULT 5.0,
      retrievability_cache REAL NOT NULL DEFAULT 0,
      reps INTEGER NOT NULL DEFAULT 0,
      lapses INTEGER NOT NULL DEFAULT 0,
      high_conf_misses INTEGER NOT NULL DEFAULT 0,
      cue_dependence_score REAL NOT NULL DEFAULT 0,
      avg_latency_log_ratio REAL NOT NULL DEFAULT 0,
      last_reviewed_at_utc TEXT,
      due_at_utc TEXT,
      updated_at_utc TEXT NOT NULL,
      PRIMARY KEY (workspace_id, concept_id),
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS topic_metadata (
      workspace_id TEXT NOT NULL,
      scope_key TEXT NOT NULL,
      scope_level TEXT NOT NULL,
      importance TEXT NOT NULL DEFAULT 'core',
      updated_at_utc TEXT NOT NULL,
      PRIMARY KEY (workspace_id, scope_key),
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS question_overrides (
      workspace_id TEXT NOT NULL,
      question_id TEXT NOT NULL,
      variant_index INTEGER NOT NULL DEFAULT -1,
      override_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      updated_at_utc TEXT NOT NULL,
      PRIMARY KEY (workspace_id, question_id, variant_index),
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS frq_prompts (
      workspace_id TEXT NOT NULL,
      id TEXT NOT NULL,
      concept_id TEXT NOT NULL,
      chapter TEXT NOT NULL,
      topic TEXT NOT NULL,
      prompt TEXT NOT NULL,
      rubric_claims_json TEXT NOT NULL,
      citation_json TEXT,
      sample_answer TEXT NOT NULL DEFAULT '',
      attempts_json TEXT NOT NULL DEFAULT '[]',
      updated_at_utc TEXT NOT NULL,
      PRIMARY KEY (workspace_id, id),
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS study_sessions (
      id TEXT NOT NULL,
      workspace_id TEXT NOT NULL,
      completed_at_utc TEXT NOT NULL,
      local_date_key TEXT NOT NULL,
      mode TEXT NOT NULL,
      scope_json TEXT NOT NULL DEFAULT '{}',
      preset_used TEXT NOT NULL DEFAULT 'standard',
      total_count INTEGER NOT NULL,
      correct_count INTEGER NOT NULL,
      active_duration_ms INTEGER NOT NULL DEFAULT 0,
      confidence_summary_json TEXT NOT NULL DEFAULT '{}',
      PRIMARY KEY (workspace_id, id),
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS checkpoints (
      id TEXT NOT NULL,
      workspace_id TEXT NOT NULL,
      created_at_utc TEXT NOT NULL,
      kind TEXT NOT NULL,
      summary_json TEXT NOT NULL,
      PRIMARY KEY (workspace_id, id),
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS recovery_events (
      id TEXT NOT NULL,
      workspace_id TEXT NOT NULL,
      created_at_utc TEXT NOT NULL,
      recovered_count INTEGER NOT NULL,
      estimated_ms INTEGER NOT NULL DEFAULT 0,
      topics_json TEXT NOT NULL DEFAULT '[]',
      PRIMARY KEY (workspace_id, id),
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS shared_banks (
      token TEXT PRIMARY KEY,
      owner_user_id TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      schema_version INTEGER NOT NULL DEFAULT 2,
      include_figure_crops INTEGER NOT NULL DEFAULT 0,
      questions_json TEXT NOT NULL,
      cards_json TEXT NOT NULL DEFAULT '[]',
      question_count INTEGER NOT NULL DEFAULT 0,
      card_count INTEGER NOT NULL DEFAULT 0,
      chapter_count INTEGER NOT NULL DEFAULT 0,
      created_at_utc TEXT NOT NULL,
      revoked_at_utc TEXT,
      FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_shared_owner ON shared_banks(owner_user_id);

    CREATE TABLE IF NOT EXISTS share_asset_grants (
      share_token TEXT NOT NULL,
      asset_id TEXT NOT NULL,
      created_at_utc TEXT NOT NULL,
      PRIMARY KEY (share_token, asset_id),
      FOREIGN KEY (share_token) REFERENCES shared_banks(token) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS assets (
      id TEXT PRIMARY KEY,
      owner_user_id TEXT,
      kind TEXT NOT NULL,
      storage_backend TEXT NOT NULL DEFAULT 'local',
      object_key TEXT NOT NULL UNIQUE,
      mime_type TEXT NOT NULL,
      byte_size INTEGER NOT NULL,
      sha256 TEXT NOT NULL,
      created_at_utc TEXT NOT NULL,
      FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS beta_feedback (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      email TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'ui',
      status TEXT NOT NULL DEFAULT 'new',
      admin_note TEXT NOT NULL DEFAULT '',
      message TEXT NOT NULL,
      asset_id TEXT,
      screenshot_data_url TEXT,
      context_json TEXT NOT NULL DEFAULT '{}',
      created_at_utc TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_feedback_created ON beta_feedback(created_at_utc DESC);

    CREATE TABLE IF NOT EXISTS sync_changelog (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      workspace_id TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      mutation_id TEXT NOT NULL UNIQUE,
      op TEXT NOT NULL,
      payload_json TEXT,
      updated_at_utc TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_sync_user_seq ON sync_changelog(user_id, seq);

    CREATE TABLE IF NOT EXISTS rate_limits (
      bucket_key TEXT PRIMARY KEY,
      count INTEGER NOT NULL,
      reset_at_ms INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS source_documents (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      workspace_id TEXT NOT NULL,
      asset_id TEXT NOT NULL,
      title TEXT NOT NULL,
      page_count INTEGER NOT NULL,
      toc_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL,
      created_at_utc TEXT NOT NULL,
      updated_at_utc TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS ingestion_jobs (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      chapter_index INTEGER NOT NULL,
      chapter_title TEXT NOT NULL,
      page_start INTEGER NOT NULL,
      page_end INTEGER NOT NULL,
      stage TEXT NOT NULL,
      priority INTEGER NOT NULL DEFAULT 10,
      progress_pct INTEGER NOT NULL DEFAULT 0,
      error_message TEXT,
      credits_reserved INTEGER NOT NULL DEFAULT 0,
      credits_committed INTEGER NOT NULL DEFAULT 0,
      attempts INTEGER NOT NULL DEFAULT 0,
      heartbeat_at_utc TEXT,
      created_at_utc TEXT NOT NULL,
      updated_at_utc TEXT NOT NULL,
      FOREIGN KEY (document_id) REFERENCES source_documents(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS page_artifacts (
      document_id TEXT NOT NULL,
      page_num INTEGER NOT NULL,
      text_content TEXT NOT NULL,
      needs_vision INTEGER NOT NULL DEFAULT 0,
      figures_json TEXT NOT NULL DEFAULT '[]',
      PRIMARY KEY (document_id, page_num),
      FOREIGN KEY (document_id) REFERENCES source_documents(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS claim_sheets (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL,
      chapter_index INTEGER NOT NULL,
      concept_id TEXT NOT NULL,
      claims_json TEXT NOT NULL,
      created_at_utc TEXT NOT NULL,
      FOREIGN KEY (document_id) REFERENCES source_documents(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS credit_balances (
      user_id TEXT PRIMARY KEY,
      balance_micros INTEGER NOT NULL DEFAULT 0,
      trial_ch1_used_at_utc TEXT,
      updated_at_utc TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS credit_ledger (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      delta_micros INTEGER NOT NULL,
      reason TEXT NOT NULL,
      ref_type TEXT,
      ref_id TEXT,
      idempotency_key TEXT NOT NULL UNIQUE,
      created_at_utc TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS stripe_events (
      event_id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      processed_at_utc TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ingestion_stage_runs (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL,
      chapter_id TEXT NOT NULL,
      stage TEXT NOT NULL,
      batch_idx TEXT NOT NULL,
      prompt_version TEXT NOT NULL,
      model_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      parent_batch_key TEXT,
      jsonl_output TEXT,
      output_hash TEXT,
      items_parsed INTEGER NOT NULL DEFAULT 0,
      items_dropped INTEGER NOT NULL DEFAULT 0,
      retry_count INTEGER NOT NULL DEFAULT 0,
      error_message TEXT,
      created_at_utc TEXT NOT NULL,
      updated_at_utc TEXT NOT NULL,
      UNIQUE (document_id, chapter_id, stage, batch_idx, prompt_version, model_id),
      FOREIGN KEY (document_id) REFERENCES source_documents(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_stage_runs_doc ON ingestion_stage_runs(document_id, chapter_id, stage);

    CREATE TABLE IF NOT EXISTS llm_telemetry (
      id TEXT PRIMARY KEY,
      document_id TEXT,
      job_id TEXT,
      stage_run_id TEXT,
      provider TEXT NOT NULL,
      model_id TEXT NOT NULL,
      stage TEXT NOT NULL,
      batch_idx TEXT,
      prompt_tokens INTEGER NOT NULL DEFAULT 0,
      completion_tokens INTEGER NOT NULL DEFAULT 0,
      reasoning_tokens INTEGER NOT NULL DEFAULT 0,
      image_count INTEGER NOT NULL DEFAULT 0,
      estimated_cost_usd REAL NOT NULL DEFAULT 0,
      latency_ms INTEGER NOT NULL DEFAULT 0,
      finish_reason TEXT,
      http_status INTEGER,
      error_summary TEXT,
      created_at_utc TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_llm_telemetry_doc ON llm_telemetry(document_id, created_at_utc DESC);

    CREATE TABLE IF NOT EXISTS reward_state (
      user_id TEXT PRIMARY KEY,
      streak_freezes INTEGER NOT NULL DEFAULT 0,
      free_library_unlocks INTEGER NOT NULL DEFAULT 0,
      unlocked_themes_json TEXT NOT NULL DEFAULT '[]',
      collectibles_json TEXT NOT NULL DEFAULT '[]',
      updated_at_utc TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS reward_events (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      month_key TEXT NOT NULL,
      trigger_type TEXT NOT NULL,
      claim_key TEXT NOT NULL UNIQUE,
      prize_kind TEXT NOT NULL,
      credit_amount INTEGER NOT NULL DEFAULT 0,
      payload_json TEXT NOT NULL DEFAULT '{}',
      created_at_utc TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_reward_events_user_month ON reward_events(user_id, month_key);

    CREATE TABLE IF NOT EXISTS library_sets (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      subject TEXT NOT NULL DEFAULT 'General',
      credit_price INTEGER NOT NULL DEFAULT 0,
      questions_json TEXT NOT NULL DEFAULT '[]',
      cards_json TEXT NOT NULL DEFAULT '[]',
      frq_prompts_json TEXT NOT NULL DEFAULT '[]',
      workspace_meta_json TEXT NOT NULL DEFAULT '{}',
      question_count INTEGER NOT NULL DEFAULT 0,
      card_count INTEGER NOT NULL DEFAULT 0,
      frq_count INTEGER NOT NULL DEFAULT 0,
      chapter_count INTEGER NOT NULL DEFAULT 0,
      published_by_user_id TEXT,
      created_at_utc TEXT NOT NULL,
      updated_at_utc TEXT NOT NULL,
      FOREIGN KEY (published_by_user_id) REFERENCES users(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_library_sets_created ON library_sets(created_at_utc DESC);

    CREATE TABLE IF NOT EXISTS edu_verification_logs (
      id TEXT PRIMARY KEY,
      edu_email TEXT NOT NULL,
      canonical_edu_email TEXT NOT NULL UNIQUE,
      edu_hash TEXT NOT NULL,
      user_id TEXT,
      user_email_snapshot TEXT NOT NULL DEFAULT '',
      verification_method TEXT NOT NULL DEFAULT 'otp',
      credits_granted INTEGER NOT NULL DEFAULT 50,
      request_ip TEXT NOT NULL DEFAULT '',
      verified_at_utc TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_edu_logs_verified ON edu_verification_logs(verified_at_utc DESC);
    CREATE INDEX IF NOT EXISTS idx_edu_logs_email ON edu_verification_logs(LOWER(edu_email));
  `);

  // Safe additive migrations for pre-existing databases
  addColumnIfMissing(db, 'users', 'role', "TEXT NOT NULL DEFAULT 'user'");
  addColumnIfMissing(db, 'users', 'status', "TEXT NOT NULL DEFAULT 'active'");
  addColumnIfMissing(db, 'users', 'status_reason', "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(db, 'users', 'status_updated_at_utc', 'TEXT');
  addColumnIfMissing(db, 'users', 'email_verified_at_utc', 'TEXT');
  addColumnIfMissing(db, 'users', 'edu_email', 'TEXT');
  addColumnIfMissing(db, 'users', 'edu_email_verified_at_utc', 'TEXT');
  addColumnIfMissing(db, 'auth_tokens', 'target_email', 'TEXT');
  addColumnIfMissing(db, 'auth_tokens', 'otp_hash', 'TEXT');
  addColumnIfMissing(db, 'auth_tokens', 'otp_attempts', 'INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'auth_tokens', 'otp_expires_at_utc', 'TEXT');
  addColumnIfMissing(db, 'questions', 'concept_id', 'TEXT');
  addColumnIfMissing(db, 'questions', 'citation_json', 'TEXT');
  addColumnIfMissing(db, 'questions', 'origin', "TEXT NOT NULL DEFAULT 'manual'");
  addColumnIfMissing(db, 'cards', 'concept_id', 'TEXT');
  addColumnIfMissing(db, 'cards', 'card_kind', "TEXT NOT NULL DEFAULT 'keypoint'");
  addColumnIfMissing(db, 'cards', 'bullets_json', "TEXT NOT NULL DEFAULT '[]'");
  addColumnIfMissing(db, 'cards', 'citation_json', 'TEXT');
  addColumnIfMissing(db, 'shared_banks', 'include_figure_crops', 'INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'shared_banks', 'include_progress', 'INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'shared_banks', 'frq_prompts_json', "TEXT NOT NULL DEFAULT '[]'");
  addColumnIfMissing(db, 'shared_banks', 'frq_count', 'INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'shared_banks', 'workspace_meta_json', "TEXT NOT NULL DEFAULT '{}'");
  addColumnIfMissing(db, 'beta_feedback', 'status', "TEXT NOT NULL DEFAULT 'new'");
  addColumnIfMissing(db, 'beta_feedback', 'admin_note', "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(db, 'beta_feedback', 'asset_id', 'TEXT');
  addColumnIfMissing(db, 'reward_state', 'welcome_library_granted', 'INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'reward_state', 'welcome_library_claimed_at_utc', 'TEXT');

  // Additive migrations for textbook ingestion v2 pipeline
  addColumnIfMissing(db, 'source_documents', 'mcq_density', 'INTEGER NOT NULL DEFAULT 100');
  addColumnIfMissing(db, 'source_documents', 'density_multiplier', 'REAL NOT NULL DEFAULT 1.0');
  addColumnIfMissing(db, 'source_documents', 'prompt_version', "TEXT NOT NULL DEFAULT 'v2.0'");
  addColumnIfMissing(db, 'source_documents', 'provider', "TEXT NOT NULL DEFAULT 'openrouter'");
  addColumnIfMissing(db, 'source_documents', 'toc_source', "TEXT NOT NULL DEFAULT 'bookmarks'");
  addColumnIfMissing(db, 'source_documents', 'generation_config_json', "TEXT NOT NULL DEFAULT '{}'");
  addColumnIfMissing(db, 'source_documents', 'detected_page_offset', 'INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'source_documents', 'offset_verification_json', 'TEXT');
  addColumnIfMissing(db, 'source_documents', 'toc_pages_json', "TEXT NOT NULL DEFAULT '[]'");
  addColumnIfMissing(db, 'source_documents', 'toc_confirmed', 'INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'source_documents', 'pages_per_sheet', 'INTEGER NOT NULL DEFAULT 1');
  addColumnIfMissing(db, 'source_documents', 'anchor_pdf_page', 'INTEGER');
  addColumnIfMissing(db, 'source_documents', 'anchor_printed_page', 'INTEGER');
  addColumnIfMissing(db, 'source_documents', 'anchor_side', "TEXT NOT NULL DEFAULT 'left'");

  addColumnIfMissing(db, 'ingestion_jobs', 'chapter_id', 'TEXT');
  addColumnIfMissing(db, 'ingestion_jobs', 'topic_manifest_json', "TEXT NOT NULL DEFAULT '[]'");
  addColumnIfMissing(db, 'ingestion_jobs', 'target_mcq_count', 'INTEGER NOT NULL DEFAULT 100');
  addColumnIfMissing(db, 'ingestion_jobs', 'target_frq_count', 'INTEGER NOT NULL DEFAULT 15');
  addColumnIfMissing(db, 'ingestion_jobs', 'target_card_count', 'INTEGER NOT NULL DEFAULT 16');
  addColumnIfMissing(db, 'ingestion_jobs', 'include_mcq', 'INTEGER NOT NULL DEFAULT 1');
  addColumnIfMissing(db, 'ingestion_jobs', 'include_frq', 'INTEGER NOT NULL DEFAULT 1');
  addColumnIfMissing(db, 'ingestion_jobs', 'include_cards', 'INTEGER NOT NULL DEFAULT 1');
  addColumnIfMissing(db, 'ingestion_jobs', 'rendered_page_count', 'INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'ingestion_jobs', 'questions_created', 'INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'ingestion_jobs', 'cards_created', 'INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'ingestion_jobs', 'frqs_created', 'INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'ingestion_jobs', 'credits_refunded', 'INTEGER NOT NULL DEFAULT 0');

  addColumnIfMissing(db, 'page_artifacts', 'webp_asset_id', 'TEXT');
  addColumnIfMissing(db, 'page_artifacts', 'bbox_index_key', 'TEXT');
  addColumnIfMissing(db, 'page_artifacts', 'page_width', 'REAL');
  addColumnIfMissing(db, 'page_artifacts', 'page_height', 'REAL');

  // Backfill any previously verified .edu emails into the immutable reuse-prevention log
  const existingEduUsers = db
    .prepare(
      `SELECT id, email, edu_email, edu_email_verified_at_utc
       FROM users
       WHERE edu_email IS NOT NULL AND TRIM(edu_email) != '' AND edu_email_verified_at_utc IS NOT NULL`
    )
    .all() as Array<{ id: string; email: string; edu_email: string; edu_email_verified_at_utc: string }>;
  for (const row of existingEduUsers) {
    const cleanEdu = row.edu_email.trim().toLowerCase();
    const at = cleanEdu.lastIndexOf('@');
    const canonical =
      at > 0
        ? `${cleanEdu.slice(0, at).split('+')[0]}@${cleanEdu.slice(at + 1)}`
        : cleanEdu;
    const eduHash = crypto.createHash('sha256').update(canonical, 'utf8').digest('hex');
    db.prepare(
      `INSERT OR IGNORE INTO edu_verification_logs
       (id, edu_email, canonical_edu_email, edu_hash, user_id, user_email_snapshot, verification_method, credits_granted, request_ip, verified_at_utc)
       VALUES (?, ?, ?, ?, ?, ?, 'legacy_backfill', 50, '', ?)`
    ).run(
      `edulog-${crypto.randomUUID()}`,
      cleanEdu,
      canonical,
      eduHash,
      row.id,
      String(row.email || '').trim().toLowerCase(),
      row.edu_email_verified_at_utc
    );
  }
}

/**
 * Idempotently moves any legacy inline base64 screenshots out of beta_feedback
 * into ObjectStore on disk and nulls the base64 column to shrink SQLite.
 */
export async function migrateFeedbackBase64ToAssets(
  db: DatabaseSync,
  objectStore: ObjectStore
): Promise<number> {
  const rows = db
    .prepare(
      `SELECT id, user_id, screenshot_data_url
       FROM beta_feedback
       WHERE screenshot_data_url IS NOT NULL AND screenshot_data_url != '' AND (asset_id IS NULL OR asset_id = '')`
    )
    .all() as Array<{ id: string; user_id: string | null; screenshot_data_url: string }>;

  let migrated = 0;
  for (const row of rows) {
    const match = row.screenshot_data_url.match(/^data:image\/(png|jpeg|webp);base64,(.+)$/);
    if (!match) continue;
    try {
      const mimeSub = match[1];
      const ext = mimeSub === 'jpeg' ? 'jpg' : mimeSub;
      const buffer = Buffer.from(match[2], 'base64');
      const stored = await objectStore.put('feedback', ext, buffer);
      const assetId = `ast-${crypto.randomUUID()}`;
      const ts = new Date().toISOString();
      db.prepare(
        `INSERT INTO assets (id, owner_user_id, kind, storage_backend, object_key, mime_type, byte_size, sha256, created_at_utc)
         VALUES (?, ?, 'feedback_screenshot', ?, ?, ?, ?, ?, ?)`
      ).run(
        assetId,
        row.user_id || null,
        stored.storageBackend,
        stored.objectKey,
        `image/${mimeSub}`,
        stored.byteSize,
        stored.sha256,
        ts
      );
      db.prepare(
        `UPDATE beta_feedback SET asset_id = ?, screenshot_data_url = NULL WHERE id = ?`
      ).run(assetId, row.id);
      migrated += 1;
    } catch {
      // Leave row intact if individual file write fails
    }
  }
  return migrated;
}
