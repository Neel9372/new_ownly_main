/**
 * Migration: Create property_valuation_history table
 * and add current_nav and last_valuation_date columns to property_funding.
 */
require('dotenv').config({ path: '../.env' });
const db = require('../db');

async function runMigration() {
  const client = await db.connect();
  try {
    console.log("🚀 Running database migration for Dynamic Valuation...");
    await client.query("BEGIN");

    // 1. Add current_nav and last_valuation_date to property_funding if not exists
    await client.query(`
      ALTER TABLE property_funding 
      ADD COLUMN IF NOT EXISTS current_nav NUMERIC,
      ADD COLUMN IF NOT EXISTS last_valuation_date TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP;
    `);
    console.log("✅ Updated property_funding table columns (current_nav, last_valuation_date).");

    // 2. Create property_valuation_history table
    await client.query(`
      CREATE TABLE IF NOT EXISTS property_valuation_history (
        id SERIAL PRIMARY KEY,
        property_id INT REFERENCES properties(id) ON DELETE CASCADE NOT NULL,
        previous_valuation NUMERIC NOT NULL,
        new_valuation NUMERIC NOT NULL,
        previous_nav NUMERIC,
        new_nav NUMERIC,
        source VARCHAR(100) DEFAULT 'MANUAL_ADMIN',
        admin_id INT REFERENCES users(id),
        notes TEXT,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
    `);
    console.log("✅ Created property_valuation_history table.");

    // 3. Backfill current_nav for existing properties where total_tokens > 0
    await client.query(`
      UPDATE property_funding
      SET current_nav = ROUND(
        COALESCE(current_valuation, token_price * total_tokens, 0) / NULLIF(total_tokens, 0),
        2
      )
      WHERE total_tokens > 0 AND (current_nav IS NULL OR current_nav = 0);
    `);
    console.log("✅ Backfilled current_nav for existing properties.");

    // 4. Ensure current_valuation is populated if null
    await client.query(`
      UPDATE property_funding
      SET current_valuation = token_price * total_tokens
      WHERE current_valuation IS NULL AND token_price IS NOT NULL AND total_tokens IS NOT NULL;
    `);
    console.log("✅ Populated missing current_valuation in property_funding.");

    await client.query("COMMIT");
    console.log("🎉 Migration completed successfully!");
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("❌ Migration failed:", err);
    process.exit(1);
  } finally {
    client.release();
    process.exit(0);
  }
}

runMigration();
