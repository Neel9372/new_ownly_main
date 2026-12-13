/**
 * OWNLY — Phase 3 Migration (Knowledge Base / RAG)
 *
 * Changes (all reversible — see rollback section):
 *  1. `knowledge_documents` — one row per indexed knowledge document
 *      (doc_key, title, version, effective_date, access classification,
 *       approval status, source file path + content hash for idempotency,
 *       source_format + source_metadata describing the origin file)
 *  2. `knowledge_chunks`    — one row per chunk with its embedding vector
 *      (document_id, chunk_index, content, section, REAL[] embedding,
 *       page_start / page_end for page-level provenance of PDF sources)
 *
 * Vector search note: pgvector is NOT installed in this environment, so
 * embeddings are stored as REAL[] and ranked with cosine similarity in the
 * application layer (knowledge-base scale is small). See ai/rag/store.js.
 *
 * Run:  node database/migrate_phase3_kb.js
 * Roll: node database/migrate_phase3_kb.js --rollback
 */

require('dotenv').config({ path: '../../.env' });
const db = require('../db');

const ROLLBACK = process.argv.includes('--rollback');

const MIGRATE_SQL = `
-- 1. Knowledge documents (registry of indexed sources)
CREATE TABLE IF NOT EXISTS knowledge_documents (
  id              SERIAL PRIMARY KEY,
  doc_key         VARCHAR(120) NOT NULL UNIQUE,
  title           VARCHAR(300) NOT NULL,
  version         VARCHAR(40)  NOT NULL DEFAULT '1.0',
  effective_date  DATE,
  access_class    VARCHAR(30)  NOT NULL DEFAULT 'PUBLIC'
                    CHECK (access_class IN
                      ('PUBLIC','AUTHENTICATED','INVESTOR','BUILDER','ADMIN')),
  approval_status VARCHAR(20)  NOT NULL DEFAULT 'DRAFT'
                    CHECK (approval_status IN ('APPROVED','DRAFT')),
  source_path     TEXT         NOT NULL,
  source_hash     VARCHAR(64)  NOT NULL,
  -- Origin format of the source file ('MARKDOWN', 'TEXT', 'PDF') and any
  -- format-specific metadata (PDF page count, fingerprint, …).
  source_format   VARCHAR(20)  NOT NULL DEFAULT 'MARKDOWN',
  source_metadata JSONB,
  indexed_at      TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
  created_at      TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
  updated_at      TIMESTAMP    DEFAULT CURRENT_TIMESTAMP
);

-- 2. Knowledge chunks (text + embedding vector)
CREATE TABLE IF NOT EXISTS knowledge_chunks (
  id            SERIAL PRIMARY KEY,
  document_id   INT NOT NULL REFERENCES knowledge_documents(id) ON DELETE CASCADE,
  chunk_index   INT NOT NULL,
  content       TEXT NOT NULL,
  section       VARCHAR(500),
  embedding     REAL[],
  content_hash  VARCHAR(64) NOT NULL,
  -- Page provenance (PDF sources). NULL for page-less documents.
  page_start    INT,
  page_end      INT,
  created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  -- Guarantees re-indexing cannot produce duplicate chunks for a document
  UNIQUE (document_id, chunk_index)
);

CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_document_id
  ON knowledge_chunks(document_id);

-- Partial index: only approved documents participate in retrieval
CREATE INDEX IF NOT EXISTS idx_knowledge_documents_approval
  ON knowledge_documents(access_class, approval_status)
  WHERE approval_status = 'APPROVED';

-- 3. Additive upgrade for databases created before PDF support existed.
--    IF NOT EXISTS keeps the migration idempotent and re-runnable.
ALTER TABLE knowledge_documents
  ADD COLUMN IF NOT EXISTS source_format   VARCHAR(20) NOT NULL DEFAULT 'MARKDOWN';
ALTER TABLE knowledge_documents
  ADD COLUMN IF NOT EXISTS source_metadata JSONB;
ALTER TABLE knowledge_chunks
  ADD COLUMN IF NOT EXISTS page_start INT;
ALTER TABLE knowledge_chunks
  ADD COLUMN IF NOT EXISTS page_end   INT;
`;

const ROLLBACK_SQL = `
-- Roll back Phase 3 (knowledge base) migration
DROP INDEX IF EXISTS idx_knowledge_documents_approval;
DROP INDEX IF EXISTS idx_knowledge_chunks_document_id;
DROP TABLE IF EXISTS knowledge_chunks;
DROP TABLE IF EXISTS knowledge_documents;
`;

async function run() {
  const sql = ROLLBACK ? ROLLBACK_SQL : MIGRATE_SQL;
  const label = ROLLBACK ? 'ROLLBACK' : 'MIGRATE';

  console.log(`\n📦 Phase 3 (knowledge base) ${label} starting…`);
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query(sql);
    await client.query('COMMIT');
    console.log(`✅ Phase 3 (knowledge base) ${label} completed successfully.\n`);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(`❌ Phase 3 (knowledge base) ${label} failed:`, err.message);
    process.exitCode = 1;
  } finally {
    client.release();
    await db.end();
  }
}

run();
