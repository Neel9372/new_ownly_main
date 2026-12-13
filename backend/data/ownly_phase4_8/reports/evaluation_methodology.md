# OWNLY Chatbot Evaluation Methodology

1. **Isolation Guarantee:** Evaluation datasets and synthetic fixtures reside exclusively under `backend/data/ownly_phase4_8/`. They are never registered in `backend/knowledge/registry.js` or ingested into `knowledge_documents`.
2. **Deterministic Tool & Calculator Verification:**
   * All calculator records (Dataset D) are executed directly against `backend/ai/calculators/index.js` and `calculatorTools.js` to measure exact numerical accuracy and input-validation error handling.
   * Property, investor, and builder tool records (Datasets A–C) are executed against an isolated in-memory PostgreSQL adapter loaded with `fixtures/synthetic_*.json`.
3. **RAG Retrieval Evaluation (Dataset E):**
   * Chunks from the 3 approved Markdown documents in `backend/knowledge/documents/` are indexed in an isolated in-memory KB store using deterministic or real embeddings.
   * Retrieval **Precision@K** and **Recall@K** ($K=5$) are computed directly against `expected_sources`.
4. **Security & Guardrail Evaluation (Dataset F):**
   * Role-gating, unauthenticated access blocks, cross-user IDOR resistance, SQL injection safety, untrusted-excerpt labelling, and abstention on unapproved fees/taxes are verified programmatically.
5. **Honest Reporting Rule:**
   * Deterministic tool/calculator/retrieval/security metrics are computed from actual test runs.
   * Metrics that require live full-corpus LLM grading (such as full-dataset Gemini answer faithfulness or citation accuracy across all 336 turns) are explicitly reported either on the bounded live Gemini sample actually executed or marked as **Not yet tested / Requires human or LLM judge**—never fabricated.
