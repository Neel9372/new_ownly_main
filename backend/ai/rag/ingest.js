/**
 * OWNLY RAG — Knowledge Ingestion Pipeline
 *
 * Reads approved documents from backend/knowledge/ (registry.js is the
 * source of truth), chunks them, embeds them, and upserts them into
 * knowledge_documents / knowledge_chunks.
 *
 * Supported source formats:
 *   - Markdown / plain text (.md, .markdown, .txt) — chunked by ai/rag/chunker
 *   - PDF (.pdf) — text extracted per page by ai/rag/pdf, then chunked per
 *     page so every chunk keeps its page number for citations.
 *
 * Idempotency:
 *   - Each document's SHA-256 content hash is stored on its row. On re-run,
 *     unchanged documents are skipped entirely (no re-chunking, no embedding
 *     API calls).
 *   - Changed documents are replaced atomically (delete + insert inside one
 *     transaction, see store.upsertDocument) — re-indexing can never leave
 *     duplicate chunks behind.
 *   - Registry keys that no longer exist are deleted (orphan cleanup), so
 *     removing a document from the registry de-indexes it.
 *
 * Approval policy:
 *   - Only entries with approvalStatus 'APPROVED' are ingested.
 *   - DRAFT entries are skipped by default. They can be indexed locally with
 *     includeDrafts: true, which is refused when NODE_ENV === 'production'.
 *
 * All side-effecting dependencies (db, embedding, file reading, pdf parsing)
 * are injectable for tests; defaults are the real implementations.
 */

const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');

const { chunkText } = require('./chunker');
const { chunkPdfPages, extractPdf } = require('./pdf');
const { embedTexts } = require('./embedder');
const store = require('./store');
const registry = require('../../knowledge/registry');

const KNOWLEDGE_ROOT = path.resolve(__dirname, '../../knowledge');
const DEFAULT_POOL = require('../../db');

/** Max characters of chunk text sent to the embedding API per request. */
const MAX_EMBED_TEXT_CHARS = 6000;

/** Knowledge document formats the pipeline can read, keyed by file extension. */
const DOC_FORMATS = {
  '.md': 'MARKDOWN',
  '.markdown': 'MARKDOWN',
  '.txt': 'TEXT',
  '.pdf': 'PDF',
};

/**
 * Resolve the source format of a registry entry from its file extension.
 * @param {string} filePath
 * @returns {string|null} 'MARKDOWN' | 'TEXT' | 'PDF' | null when unsupported
 */
function detectFormat(filePath) {
  const ext = path.extname(String(filePath || '')).toLowerCase();
  return DOC_FORMATS[ext] || null;
}

function sha256(input) {
  return crypto.createHash('sha256').update(input).digest('hex');
}

/**
 * Select which registry entries to ingest.
 * @param {Array}  registryDocs
 * @param {object} [opts]
 * @param {boolean} [opts.includeDrafts]
 * @param {string}  [opts.nodeEnv]
 * @returns {{docs: Array, skippedDrafts: number}}
 */
function selectDocs(registryDocs, opts = {}) {
  const nodeEnv = opts.nodeEnv || process.env.NODE_ENV || 'development';
  const includeDrafts = opts.includeDrafts === true;

  if (includeDrafts && nodeEnv === 'production') {
    throw new Error('Ingesting DRAFT documents is refused when NODE_ENV=production.');
  }

  const docs = [];
  let skippedDrafts = 0;
  for (const doc of registryDocs) {
    const approved = doc.approvalStatus === 'APPROVED';
    if (approved || includeDrafts) docs.push(doc);
    else skippedDrafts++;
  }
  return { docs, skippedDrafts };
}

/**
 * Turn a source file into chunks ready for embedding.
 *
 * All chunks share one shape so the store, the embedder and the retrieval
 * layer never need to care about the source format:
 *   { chunk_index, content, section, page_start, page_end }
 *
 * @param {Buffer} rawBytes raw file bytes
 * @param {string} format   'MARKDOWN' | 'TEXT' | 'PDF'
 * @param {object} [opts]
 * @returns {Promise<{chunks: Array, meta: object|null}>}
 */
async function buildChunks(rawBytes, format, opts = {}) {
  const chunkOptions = {};
  if (Number.isInteger(opts.maxChars)) chunkOptions.maxChars = opts.maxChars;
  if (Number.isInteger(opts.overlapChars)) chunkOptions.overlapChars = opts.overlapChars;

  if (format === 'PDF') {
    const extract = opts.extractPdf || extractPdf;
    const { pages, meta } = await extract(rawBytes, { maxPages: opts.maxPdfPages });
    const chunks = chunkPdfPages(pages, chunkOptions).map(c => ({
      chunk_index: c.chunk_index,
      content: c.content,
      section: c.section,
      page_start: c.page,
      page_end: c.page,
    }));
    return { chunks, meta: meta || null };
  }

  const text = rawBytes.toString('utf8');
  const chunks = chunkText(text, chunkOptions).map(c => ({
    chunk_index: c.chunk_index,
    content: c.content,
    section: c.section,
    page_start: null,
    page_end: null,
  }));
  return { chunks, meta: null };
}

/**
 * Ingest a single registry entry (chunk → embed → upsert).
 * Shared by the full-run loop so it can be unit-tested in isolation.
 */
async function ingestDocument(doc, opts = {}) {
  const dbLike = opts.dbLike || DEFAULT_POOL;
  const embed = opts.embedTexts || embedTexts;
  const readFile = opts.readFile || (p => fs.readFile(p));
  const logger = opts.logger || console;

  const absPath = path.join(KNOWLEDGE_ROOT, doc.file);
  const sourcePath = `knowledge/${doc.file}`.replace(/\\/g, '/');

  const format = detectFormat(doc.file);
  if (!format) {
    throw new Error(
      `Unsupported knowledge document format for "${doc.key}" (file: ${doc.file}). ` +
      `Supported extensions: ${Object.keys(DOC_FORMATS).join(', ')}.`
    );
  }

  const raw = await readFile(absPath);
  const rawBytes = Buffer.isBuffer(raw) ? raw : Buffer.from(String(raw), 'utf8');
  // Hash the raw file bytes — identical for every format, and it is what
  // makes re-running the pipeline a no-op when nothing changed.
  const sourceHash = sha256(rawBytes);

  // Fast path: unchanged content already indexed → skip (idempotent, no API calls)
  const existing = await store.getDocumentByKey(doc.key, dbLike);
  if (existing && existing.source_hash === sourceHash && Number(existing.chunk_count) > 0) {
    logger.log?.(`  = ${doc.key}: unchanged, skipped`);
    return { key: doc.key, status: 'skipped', chunks: Number(existing.chunk_count) };
  }

  const { chunks, meta } = await buildChunks(rawBytes, format, opts);
  if (chunks.length === 0) {
    logger.warn?.(`  ! ${doc.key}: document produced no chunks — not indexed`);
    return { key: doc.key, status: 'empty', chunks: 0 };
  }

  // Bound the text sent to the embedding model
  const vectors = await embed(chunks.map(c => c.content.slice(0, MAX_EMBED_TEXT_CHARS)));

  const enriched = chunks.map((c, i) => ({
    ...c,
    embedding: vectors[i],
    contentHash: sha256(c.content),
  }));

  await store.upsertDocument(
    {
      key: doc.key,
      title: doc.title,
      version: doc.version,
      effectiveDate: doc.effectiveDate,
      accessClass: doc.accessClass,
      approvalStatus: doc.approvalStatus,
      sourcePath,
      sourceHash,
      sourceFormat: format,
      sourceMetadata: meta,
    },
    enriched,
    dbLike
  );

  logger.log?.(
    `  ✓ ${doc.key}: ${chunks.length} chunk(s) indexed (v${doc.version}, ${format})`
  );
  return { key: doc.key, status: 'ingested', chunks: chunks.length };
}

/**
 * Run a full ingestion pass over the registry.
 *
 * @param {object}  [opts]
 * @param {boolean} [opts.includeDrafts] — index DRAFT docs too (non-production only)
 * @param {object}  [opts.dbLike]
 * @param {Function}[opts.embedTexts]
 * @param {Function}[opts.readFile]
 * @param {Function}[opts.extractPdf]   — PDF text extractor (tests)
 * @param {number}  [opts.maxChars]
 * @param {number}  [opts.overlapChars]
 * @param {object}  [opts.logger]
 * @param {Array}   [opts.registryDocs]  — override registry (tests)
 * @param {boolean} [opts.skipOrphanCleanup]
 * @returns {Promise<{ingested:number, skipped:number, empty:number,
 *                    chunksTotal:number, draftsSkipped:number, orphansRemoved:number}>}
 */
async function ingestAll(opts = {}) {
  const logger = opts.logger || console;
  const registryDocs = opts.registryDocs || registry.documents;
  const dbLike = opts.dbLike || DEFAULT_POOL;

  const { docs, skippedDrafts } = selectDocs(registryDocs, {
    includeDrafts: opts.includeDrafts,
    nodeEnv: opts.nodeEnv,
  });

  const summary = {
    ingested: 0,
    skipped: 0,
    empty: 0,
    chunksTotal: 0,
    draftsSkipped: skippedDrafts,
    orphansRemoved: 0,
  };

  for (const doc of docs) {
    const result = await ingestDocument(doc, opts);
    if (result.status === 'ingested') {
      summary.ingested++;
      summary.chunksTotal += result.chunks;
    } else if (result.status === 'skipped') {
      summary.skipped++;
      summary.chunksTotal += result.chunks;
    } else {
      summary.empty++;
    }
  }

  if (!opts.skipOrphanCleanup && docs.length > 0) {
    summary.orphansRemoved = await store.deleteOrphanDocuments(
      docs.map(d => d.key),
      dbLike
    );
    if (summary.orphansRemoved > 0) {
      logger.log?.(`  − ${summary.orphansRemoved} orphan document(s) de-indexed`);
    }
  }

  return summary;
}

module.exports = {
  ingestAll,
  ingestDocument,
  selectDocs,
  buildChunks,
  detectFormat,
  sha256,
  DOC_FORMATS,
  KNOWLEDGE_ROOT,
};
