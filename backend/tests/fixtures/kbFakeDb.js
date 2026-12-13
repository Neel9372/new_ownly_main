/**
 * Shared in-memory FakeDB that mirrors the SQL used by ai/rag/store.js.
 *
 * Used by both the existing Phase 3 suite and the new PDF/ingestion tests
 * so every SQL path (upsert/get/search/delete-orphan) stays in lockstep.
 */

function createKbFakeDb() {
  const state = { docs: [], chunks: [], nextDocId: 1, nextChunkId: 1, lastSql: '' };
  const sqlOf = (sql) => String(sql).replace(/\s+/g, ' ').trim();

  async function query(sql, params = []) {
    const s = sqlOf(sql);
    state.lastSql = s;

    if (/^(BEGIN|COMMIT|ROLLBACK)/.test(s)) return { rows: [] };

    // Agent session helpers (phase 2 contract)
    if (s.includes('INSERT INTO ai_chat_sessions')) return { rows: [{ id: 77 }] };
    if (s.includes('INSERT INTO ai_chat_messages')) return { rows: [] };
    if (s.includes('UPDATE ai_chat_sessions SET updated_at')) return { rows: [] };
    if (s.includes('FROM ai_chat_messages')) return { rows: [] };
    if (s.includes('FROM ai_chat_sessions')) return { rows: [] };

    // getDocumentByKey
    if (s.includes('SELECT d.id, d.source_hash') && s.includes('WHERE d.doc_key = $1')) {
      const doc = state.docs.find(d => d.key === params[0]);
      if (!doc) return { rows: [] };
      const chunk_count = state.chunks.filter(c => c.document_id === doc.id).length;
      return { rows: [{ id: doc.id, source_hash: doc.source_hash, chunk_count }] };
    }

    // upsertDocument: document upsert
    if (s.includes('INSERT INTO knowledge_documents') && s.includes('ON CONFLICT (doc_key)')) {
      const [key, title, version, effectiveDate, accessClass, approvalStatus, sourcePath, sourceHash,
             sourceFormat, sourceMetadata] = params;
      let doc = state.docs.find(d => d.key === key);
      if (doc) {
        Object.assign(doc, {
          title,
          version,
          effective_date: effectiveDate,
          access_class: accessClass,
          approval_status: approvalStatus,
          source_path: sourcePath,
          source_hash: sourceHash,
          source_format: sourceFormat,
          source_metadata: sourceMetadata ? JSON.parse(sourceMetadata) : null,
        });
      } else {
        doc = {
          id: state.nextDocId++,
          key,
          title,
          version,
          effective_date: effectiveDate,
          access_class: accessClass,
          approval_status: approvalStatus,
          source_path: sourcePath,
          source_hash: sourceHash,
          source_format: sourceFormat,
          source_metadata: sourceMetadata ? JSON.parse(sourceMetadata) : null,
        };
        state.docs.push(doc);
      }
      return { rows: [{ id: doc.id }] };
    }

    // upsertDocument: replace chunks
    if (s.includes('DELETE FROM knowledge_chunks WHERE document_id = $1')) {
      state.chunks = state.chunks.filter(c => c.document_id !== params[0]);
      return { rows: [] };
    }
    if (s.includes('INSERT INTO knowledge_chunks')) {
      const [document_id, chunk_index, content, section, embedding, content_hash,
             page_start, page_end] = params;
      state.chunks.push({
        id: state.nextChunkId++,
        document_id,
        chunk_index,
        content,
        section,
        embedding,
        content_hash,
        page_start,
        page_end,
      });
      return { rows: [] };
    }

    // searchChunks candidate scan (approval + access enforced here, as in SQL)
    if (s.includes('FROM knowledge_chunks c') && s.includes('JOIN knowledge_documents d')) {
      const [classes, limit] = params;
      const rows = state.chunks
        .map(c => {
          const d = state.docs.find(x => x.id === c.document_id);
          return d
            ? {
                ...c,
                doc_key: d.key,
                title: d.title,
                version: d.version,
                effective_date: d.effective_date,
                access_class: d.access_class,
                approval_status: d.approval_status,
                source_format: d.source_format,
              }
            : null;
        })
        .filter(Boolean)
        .filter(
          r =>
            r.approval_status === 'APPROVED' &&
            classes.includes(r.access_class) &&
            r.embedding != null
        )
        .sort((a, b) => a.id - b.id)
        .slice(0, limit);
      return { rows };
    }

    // deleteOrphanDocuments
    if (s.includes('DELETE FROM knowledge_documents') && s.includes('RETURNING doc_key')) {
      const currentKeys = params[0] || [];
      const removed = state.docs.filter(
        d => d.source_path && d.source_path.startsWith('knowledge/') && !currentKeys.includes(d.key)
      );
      state.docs = state.docs.filter(d => !removed.includes(d));
      state.chunks = state.chunks.filter(c => !removed.some(d => d.id === c.document_id));
      return { rows: removed.map(d => ({ doc_key: d.key })) };
    }

    throw new Error(`FakeDB: unhandled SQL: ${s.slice(0, 180)}`);
  }

  return {
    query,
    connect: async () => ({ query, release: () => {} }),
    end: async () => {},
    __state: state,
  };
}

module.exports = { createKbFakeDb };
