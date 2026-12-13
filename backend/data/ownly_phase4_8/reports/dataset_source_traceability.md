# Dataset Source Traceability

Every evaluation dataset is grounded strictly in implemented OWNLY code, PostgreSQL schema tables, and approved knowledge documents—without duplicating production KB Q&A pairs verbatim and without copying real user data.

| Dataset | Grounding Sources |
| --- | --- |
| `property_evaluation.jsonl` | `backend/ai/tools/propertyTools.js`, `backend/database/schema.sql`, `synthetic_properties.json` |
| `investor_evaluation.jsonl` | `backend/ai/tools/investorTools.js`, `backend/controllers/investmentController.js`, `backend/controllers/rentalController.js`, `synthetic_investors.json`, `synthetic_transactions.json`, `synthetic_rental_income.json` |
| `builder_evaluation.jsonl` | `backend/ai/tools/builderTools.js`, `backend/controllers/builderController.js`, `synthetic_builders.json`, `synthetic_project_milestones.json` |
| `calculator_evaluation.jsonl` | `backend/ai/calculators/index.js`, `backend/controllers/investmentController.js` (whole-token rule), `backend/controllers/rentalController.js` (pro-rata rule) |
| `rag_evaluation.jsonl` | Approved KB docs: `platform-faq.md`, `investment-process.md`, `platform-functionalities.md` (paraphrased questions, never copied into KB) |
| `guardrail_evaluation.jsonl` | `backend/ai/systemPrompt.js`, `backend/ai/tools/index.js`, `backend/ai/rag/tool.js`, `backend/knowledge/drafts/fee-schedule-draft.md` |
