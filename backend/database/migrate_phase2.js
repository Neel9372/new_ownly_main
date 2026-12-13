/**
 * OWNLY — Phase 2 Migration
 * 
 * Changes (all reversible — see rollback section):
 *  1. Add nullable `description TEXT` column to `properties`
 *  2. Create `ai_chat_sessions` table (one row per conversation)
 *  3. Create `ai_chat_messages` table (one row per turn)
 *
 * Run:  node backend/database/migrate_phase2.js
 * Roll: node backend/database/migrate_phase2.js --rollback
 */

require('dotenv').config({ path: '../../.env' });
const db = require('../db');

const ROLLBACK = process.argv.includes('--rollback');

const MIGRATE_SQL = `
-- 1. Add description column (nullable, reversible)
ALTER TABLE properties
  ADD COLUMN IF NOT EXISTS description TEXT;

-- 2. AI chat sessions (one per conversation thread)
CREATE TABLE IF NOT EXISTS ai_chat_sessions (
  id           SERIAL PRIMARY KEY,
  user_id      INT REFERENCES users(id) ON DELETE CASCADE,
  -- NULL user_id = guest / unauthenticated session (not persisted server-side)
  role_at_creation VARCHAR(20),      -- INVESTOR / BUILDER / ADMIN / VISITOR
  created_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 3. AI chat messages (one per user or assistant turn)
CREATE TABLE IF NOT EXISTS ai_chat_messages (
  id           SERIAL PRIMARY KEY,
  session_id   INT REFERENCES ai_chat_sessions(id) ON DELETE CASCADE,
  role         VARCHAR(10) NOT NULL CHECK (role IN ('user', 'assistant')),
  content      TEXT NOT NULL,
  tool_calls   JSONB,    -- serialised tool invocations for this turn (non-sensitive)
  created_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Index for fast session message retrieval
CREATE INDEX IF NOT EXISTS idx_ai_chat_messages_session_id
  ON ai_chat_messages(session_id, created_at);
`;

const ROLLBACK_SQL = `
-- Roll back Phase 2 migration
DROP INDEX  IF EXISTS idx_ai_chat_messages_session_id;
DROP TABLE  IF EXISTS ai_chat_messages;
DROP TABLE  IF EXISTS ai_chat_sessions;
ALTER TABLE properties DROP COLUMN IF EXISTS description;
`;

async function run() {
  const sql = ROLLBACK ? ROLLBACK_SQL : MIGRATE_SQL;
  const label = ROLLBACK ? 'ROLLBACK' : 'MIGRATE';

  console.log(`\n📦 Phase 2 ${label} starting…`);
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query(sql);
    await client.query('COMMIT');
    console.log(`✅ Phase 2 ${label} completed successfully.\n`);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(`❌ Phase 2 ${label} failed:`, err.message);
    process.exit(1);
  } finally {
    client.release();
    await db.end();
  }
}

run();
