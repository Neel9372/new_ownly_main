/**
 * OWNLY — Password Reset OTP Migration
 *
 * Creates the table used to persist hashed reset OTPs so that
 * POST /auth/reset-password can verify a code server-side.
 *
 * 1. password_reset_otps — one row per issued reset code
 *
 * Run:  node database/migrate_password_reset.js          (from backend/)
 * Roll: node database/migrate_password_reset.js --rollback
 */

require('dotenv').config({ path: '../.env' });
const db = require('../db');

const ROLLBACK = process.argv.includes('--rollback');

const MIGRATE_SQL = `
CREATE TABLE IF NOT EXISTS password_reset_otps (
  id          SERIAL PRIMARY KEY,
  user_id     INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  otp_hash    TEXT NOT NULL,                      -- bcrypt hash of the 6-digit code
  attempts    INT NOT NULL DEFAULT 0,             -- failed verification attempts
  max_attempts INT NOT NULL DEFAULT 5,
  expires_at  TIMESTAMP NOT NULL,                 -- 10 minutes from issue
  used_at     TIMESTAMP,                          -- set once verified successfully
  created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_password_reset_otps_user
  ON password_reset_otps(user_id, created_at DESC);
`;

const ROLLBACK_SQL = `
DROP INDEX IF EXISTS idx_password_reset_otps_user;
DROP TABLE IF EXISTS password_reset_otps;
`;

async function run() {
  const sql = ROLLBACK ? ROLLBACK_SQL : MIGRATE_SQL;
  const label = ROLLBACK ? 'ROLLBACK' : 'MIGRATE';

  console.log(`\nPassword-reset OTP ${label} starting...`);
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query(sql);
    await client.query('COMMIT');
    console.log(`Password-reset OTP ${label} completed successfully.\n`);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(`Password-reset OTP ${label} failed:`, err.message);
    process.exitCode = 1;
  } finally {
    client.release();
    await db.end();
  }
}

run();
