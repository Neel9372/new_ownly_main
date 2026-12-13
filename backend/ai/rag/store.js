/**
 * OWNLY RAG — Vector Store
 *
 * PostgreSQL persistence + retrieval for knowledge chunks.
 *
 * Vector search design: this environment has no pgvector extension, so
 * embeddings are stored in a REAL[] column and ranked with cosine similarity
 * in the application layer. Retrieval is bounded:
 *   - SQL pre-filters to APPROVED documents whose access_class is allowed
 *     for the caller's role (server-side enforcement — the caller never
 *     supplies the class list),
 *   - scans at most MAX_SCAN_CANDIDATES chunks,
 *   - ranks in-process and returns at most `topK` results above MIN_SCORE.
 * This is appropriate at knowledge-base scale (hundreds–low-thousands of
 * chunks). If the index grows to ~100k+ chunks, migrate to pgvector.
 *
 * All db access is injectable (dbLike parameter) for tests; the default is
 * the shared pool from ../../db.
 */

const DEFAULT_POOL = require('../../db');

// ── Access classification ─────────────────────────────────────────────────────

const ACCESS_CLASSES = ['PUBLIC', 'AUTHENTICATED', 'INVESTOR', 'BUILDER', 'ADMIN'];

/**
 * Server-side access mapping: which document access classes each role may
 * read. Fail-closed — a document with an unrecognised class never matches
 * because only classes listed here are requested from the database.
 *
 * @param {string} role — VISITOR | INVESTOR | BUILDER | ADMIN
 * @returns {string[]} allowed access classes
 */
function allowedAccessClasses(role) {
  switch (role) {
    case 'INVESTOR': return ['PUBLIC', 'AUTHENTICATED', 'INVESTOR'];
    case 'BUILDER':  return ['PUBLIC', 'AUTHENTICATED', 'BUILDER'];
    case 'ADMIN':    return ['PUBLIC', 'AUTHENTICATED', 'ADMIN'];
    case 'VISITOR':
    default:
      // Not logged in — public documents only.
      return ['PUBLIC'];
  }
}

/** Format a pg date column (JS Date) or ISO string as YYYY-MM-DD (local-safe). */
function formatDate(value) {
  if (!value) return null;
  if (value instanceof Date) {
    const mm = String(value.getMonth() + 1).padStart(2, '0');
    const dd = String(value.getDate()).padStart(2, '0');
    return `${value.getFullYear()}-${mm}-${dd}`;
  }
  return String(value).slice(0, 10);
}

// ── Ranking (pure) ────────────────────────────────────────────────────────────

function cosineSimilarity(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length === 0 || a.length !== b.length) {
    return -1; // dimension mismatch — never a valid match
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return -1;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * Rank candidate rows against a query embedding (pure function).
 *
 * @param {Array} candidates — rows from searchChunks' SQL (must include
 *                             an `embedding` array plus metadata fields)
 * @param {number[]} queryEmbedding
 * @param {object}  [opts]
 * @param {number}  [opts.topK]    max results (default 5, hard-capped at 8)
 * @param {number}  [opts.minScore] relevance floor (default 0.30)
 * @returns {Array<{documentId, docKey, title, version, effectiveDate,
 *                  accessClass, chunkId, chunkIndex, section, text, score,
 *                  pageStart, pageEnd, sourceFormat}>}
 */
function rankChunks(candidates, queryEmbedding, opts = {}) {
  const topK = Math.min(Math.max(1, opts.topK || 5), 8);
  const minScore = typeof opts.minScore === 'number' ? opts.minScore : 0.30;

  const scored = [];
  for (const row of candidates) {
    const score = cosineSimilarity(queryEmbedding, row.embedding);
    if (score < minScore) continue;
    scored.push({
      documentId: row.document_id,
      docKey: row.doc_key,
      title: row.title,
      version: row.version,
      effectiveDate: formatDate(row.effective_date),
      accessClass: row.access_class,
      chunkId: row.id,
      chunkIndex: row.chunk_index,
      section: row.section,
      text: row.content,
      score: Math.round(score * 1000) / 1000,
      // Page provenance (PDF sources); null for page-less documents.
      pageStart: row.page_start == null ? null : Number(row.page_start),
      pageEnd: row.page_end == null ? null : Number(row.page_end),
      sourceFormat: row.source_format || null,
    });
  }

  scored.sort((x, y) => y.score - x.score || x.chunkId - y.chunkId);
  return scored.slice(0, topK);
}

// ── SQL retrieval ─────────────────────────────────────────────────────────────

const MAX_SCAN_CANDIDATES = 4000;

/**
 * Fetch approved candidates allowed for the given role, then rank them.
 *
 * @param {object}   params
 * @param {number[]} params.queryEmbedding
 * @param {string}   params.role         — caller role (access classes derived server-side)
 * @param {number}   [params.topK]
 * @param {number}   [params.minScore]
 * @param {object}   [dbLike]
 * @returns {Promise<Array>} ranked results (see rankChunks)
 */
async function searchChunks({ queryEmbedding, role, topK, minScore }, dbLike) {
  const dbRef = dbLike || DEFAULT_POOL;
  const classes = allowedAccessClasses(role);

  const result = await dbRef.query(
    `SELECT c.id, c.document_id, c.chunk_index, c.content, c.section, c.embedding,
            c.page_start, c.page_end,
            d.doc_key, d.title, d.version, d.effective_date, d.access_class,
            d.source_format
       FROM knowledge_chunks c
       JOIN knowledge_documents d ON d.id = c.document_id
      WHERE d.approval_status = 'APPROVED'
        AND d.access_class = ANY($1)
        AND c.embedding IS NOT NULL
      ORDER BY c.id
      LIMIT $2`,
    [classes, MAX_SCAN_CANDIDATES]
  );

  return rankChunks(result.rows || [], queryEmbedding, { topK, minScore });
}

// ── Document/chunk persistence (ingestion) ────────────────────────────────────

/**
 * Look up an indexed document by key.
 * @returns {Promise<{id, source_hash, chunk_count}|null>}
 */
async function getDocumentByKey(docKey, dbLike) {
  const dbRef = dbLike || DEFAULT_POOL;
  const result = await dbRef.query(
    `SELECT d.id, d.source_hash,
            (SELECT COUNT(*) FROM knowledge_chunks c WHERE c.document_id = d.id) AS chunk_count
       FROM knowledge_documents d
      WHERE d.doc_key = $1`,
    [docKey]
  );
  return result.rows[0] || null;
}

/**
 * Upsert a document and replace its chunks atomically.
 * Because chunks are deleted and re-inserted for the document inside one
 * transaction, repeated ingestion can never produce duplicate chunks.
 *
 * @param {object} doc — {key,title,version,effectiveDate,accessClass,approvalStatus,
 *                        sourcePath,sourceHash,sourceFormat?,sourceMetadata?}
 * @param {Array}  chunks — [{chunk_index, content, section, embedding,
 *                             contentHash, page_start?, page_end?}]
 * @param {object} [dbLike]
 * @returns {Promise<{documentId: number}>}
 */
async function upsertDocument(doc, chunks, dbLike) {
  const dbRef = dbLike || DEFAULT_POOL;
  const client = typeof dbRef.connect === 'function' ? await dbRef.connect() : dbRef;
  const release = client !== dbRef && typeof client.release === 'function'
    ? () => client.release()
    : () => {};

  try {
    await client.query('BEGIN');

    const docResult = await client.query(
      `INSERT INTO knowledge_documents
         (doc_key, title, version, effective_date, access_class, approval_status,
          source_path, source_hash, source_format, source_metadata,
          indexed_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
       ON CONFLICT (doc_key) DO UPDATE SET
         title          = EXCLUDED.title,
         version        = EXCLUDED.version,
         effective_date = EXCLUDED.effective_date,
         access_class   = EXCLUDED.access_class,
         approval_status= EXCLUDED.approval_status,
         source_path    = EXCLUDED.source_path,
         source_hash    = EXCLUDED.source_hash,
         source_format  = EXCLUDED.source_format,
         source_metadata= EXCLUDED.source_metadata,
         indexed_at     = CURRENT_TIMESTAMP,
         updated_at     = CURRENT_TIMESTAMP
       RETURNING id`,
      [
        doc.key,
        doc.title,
        doc.version,
        doc.effectiveDate || null,
        doc.accessClass,
        doc.approvalStatus,
        doc.sourcePath,
        doc.sourceHash,
        doc.sourceFormat || 'MARKDOWN',
        doc.sourceMetadata ? JSON.stringify(doc.sourceMetadata) : null,
      ]
    );
    const documentId = docResult.rows[0].id;

    await client.query('DELETE FROM knowledge_chunks WHERE document_id = $1', [documentId]);

    for (const chunk of chunks) {
      await client.query(
        `INSERT INTO knowledge_chunks
           (document_id, chunk_index, content, section, embedding, content_hash,
            page_start, page_end)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          documentId,
          chunk.chunk_index,
          chunk.content,
          chunk.section || null,
          chunk.embedding,
          chunk.contentHash,
          chunk.page_start == null ? null : chunk.page_start,
          chunk.page_end == null ? null : chunk.page_end,
        ]
      );
    }

    await client.query('COMMIT');
    return { documentId };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    release();
  }
}

/**
 * Delete indexed documents that were removed from the registry.
 * Only touches documents previously ingested by this pipeline
 * (source_path under 'knowledge/'), so externally-managed rows are safe.
 *
 * @param {string[]} currentKeys — registry keys that should remain indexed
 * @param {object} [dbLike]
 * @returns {Promise<number>} number of orphan documents removed
 */
async function deleteOrphanDocuments(currentKeys, dbLike) {
  const dbRef = dbLike || DEFAULT_POOL;
  const result = await dbRef.query(
    `DELETE FROM knowledge_documents
      WHERE source_path LIKE 'knowledge/%'
        AND NOT (doc_key = ANY($1))
      RETURNING doc_key`,
    [currentKeys.length ? currentKeys : ['\u0000']]
  );
  return (result.rows || []).length;
}

module.exports = {
  ACCESS_CLASSES,
  allowedAccessClasses,
  cosineSimilarity,
  rankChunks,
  searchChunks,
  getDocumentByKey,
  upsertDocument,
  deleteOrphanDocuments,
  MAX_SCAN_CANDIDATES,
};
