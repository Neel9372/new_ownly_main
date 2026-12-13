/**
 * OWNLY — Knowledge Document Registry
 *
 * Single source of truth for which documents exist, where they live on disk,
 * and how they are classified. The ingestion pipeline (ai/rag/ingest.js)
 * reads this registry, ingests ONLY entries with approvalStatus 'APPROVED',
 * and stores this metadata alongside each chunk for source attribution.
 *
 * Fields:
 *   key             Stable identifier (becomes knowledge_documents.doc_key)
 *   title           Human title — cited in assistant answers
 *   file            Path relative to this directory (backend/knowledge/)
 *                   Supported formats: .md / .markdown / .txt / .pdf
 *   version         Bump when content changes materially
 *   effectiveDate   When the document takes effect (YYYY-MM-DD)
 *   accessClass     PUBLIC | AUTHENTICATED | INVESTOR | BUILDER | ADMIN
 *                   Enforced server-side at query time (see ai/rag/store.js)
 *   approvalStatus  APPROVED | DRAFT — DRAFT documents are never ingested
 *
 * To publish a draft: change approvalStatus to 'APPROVED', set
 * effectiveDate, bump version if needed, then run `npm run kb:ingest`.
 */

module.exports = {
  documents: [
    {
      key: 'platform-faq',
      title: 'OWNLY Platform FAQ',
      file: 'documents/platform-faq.md',
      version: '1.0',
      effectiveDate: '2026-10-19',
      accessClass: 'PUBLIC',
      approvalStatus: 'APPROVED',
    },
    {
      key: 'investment-process',
      title: 'Investment Process & Exit Rules',
      file: 'documents/investment-process.md',
      version: '1.0',
      effectiveDate: '2026-10-19',
      accessClass: 'PUBLIC',
      approvalStatus: 'APPROVED',
    },
    {
      key: 'platform-functionalities',
      title: 'OWNLY Platform Functionalities Guide',
      file: 'documents/platform-functionalities.md',
      version: '1.0',
      effectiveDate: '2026-12-11',
      accessClass: 'PUBLIC',
      approvalStatus: 'APPROVED',
    },
    {
      key: 'fee-schedule-draft',
      title: 'OWNLY Fee Schedule (DRAFT — not published)',
      file: 'drafts/fee-schedule-draft.md',
      version: '0.1',
      effectiveDate: null,
      accessClass: 'PUBLIC',
      approvalStatus: 'DRAFT',
    },
    {
      // PDF source. The document itself states it is a "project knowledge
      // draft" whose statements are proposals awaiting OWNLY sign-off, so it
      // is registered as DRAFT and is NOT ingested by the normal pipeline.
      // To publish: set approvalStatus 'APPROVED', set effectiveDate, bump
      // version, then run `npm run kb:ingest`.
      key: 'ownly-ai-knowledge-base-notes',
      title: 'OWNLY AI Knowledge Base Notes (Project draft)',
      file: 'documents/OWNLY_AI_Knowledge_Base_Notes.pdf',
      version: '1.0',
      effectiveDate: null,
      accessClass: 'PUBLIC',
      approvalStatus: 'DRAFT',
    },
  ],
};
