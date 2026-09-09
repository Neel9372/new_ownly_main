// Migration: add photos column to project_updates table
const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "../../.env") });
const db = require("../db");

async function migrate() {
  try {
    await db.query(`
      ALTER TABLE project_updates
        ADD COLUMN IF NOT EXISTS photos JSONB DEFAULT '[]'::jsonb
    `);
    console.log("✅ Migration successful: added photos column to project_updates");
    process.exit(0);
  } catch (err) {
    console.error("❌ Migration failed:", err.message);
    process.exit(1);
  }
}

migrate();
