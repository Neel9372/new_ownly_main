/**
 * OWNLY — Knowledge Base Ingestion CLI
 *
 * Reads approved documents from backend/knowledge/ (see knowledge/registry.js),
 * chunks them, embeds them (Gemini text-embedding-004), and upserts them into
 * knowledge_documents / knowledge_chunks.
 *
 * Usage:
 *   npm run kb:ingest                  # index APPROVED documents only
 *   npm run kb:ingest -- --drafts      # also index DRAFT documents (refused
 *                                      # when NODE_ENV=production)
 *   npm run kb:ingest -- --dry-run     # show what would be indexed, no writes
 *   npm run kb:ingest -- --no-orphans  # skip orphan cleanup
 *
 * Requires: GEMINI_API_KEY in root .env, and the Phase 3 migration applied
 *   (npm run db:migrate:phase3)
 *
 * Re-running is safe: unchanged documents are skipped (no API calls),
 * changed documents are replaced atomically (no duplicate chunks).
 */

require('dotenv').config({ path: require('path').resolve(__dirname, '../../.env') });

const registry = require('../knowledge/registry');
const { ingestAll, selectDocs, detectFormat } = require('../ai/rag/ingest');

async function main() {
  const args = process.argv.slice(2);
  const includeDrafts = args.includes('--drafts');
  const skipOrphanCleanup = args.includes('--no-orphans');
  const dryRun = args.includes('--dry-run');

  const { docs, skippedDrafts } = selectDocs(registry.documents, { includeDrafts });

  console.log('\n📚 OWNLY knowledge ingestion');
  console.log(`   Registry entries : ${registry.documents.length}`);
  console.log(`   To index          : ${docs.length}`);
  if (skippedDrafts > 0) {
    console.log(`   DRAFT (skipped)   : ${skippedDrafts} — approve in registry.js to publish`);
  }

  if (dryRun) {
    for (const d of docs) {
      const format = detectFormat(d.file) || 'UNSUPPORTED';
      console.log(
        `   • ${d.key} — "${d.title}" (${d.approvalStatus}, v${d.version}, ${d.accessClass}, ${format})`
      );
    }
    console.log('\n(dry run — no changes made)\n');
    return;
  }

  const summary = await ingestAll({
    includeDrafts,
    skipOrphanCleanup,
    logger: console,
  });

  console.log('\n✅ Ingestion complete:');
  console.log(`   indexed    : ${summary.ingested}`);
  console.log(`   unchanged  : ${summary.skipped}`);
  console.log(`   empty      : ${summary.empty}`);
  console.log(`   chunks     : ${summary.chunksTotal}`);
  console.log(`   orphans out: ${summary.orphansRemoved}\n`);
}

main().catch(err => {
  console.error('\n❌ Ingestion failed:', err.message);
  process.exitCode = 1;
});
