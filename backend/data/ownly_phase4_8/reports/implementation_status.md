# OWNLY — Pre-Implementation Codebase Audit & Implementation Status Report

**Audit Date:** 2026-12-11  
**Scope:** Full inspection of `backend/ai/`, `backend/controllers/`, `backend/routes/`, `backend/middleware/`, `backend/database/`, `backend/service/`, `backend/knowledge/`, `backend/tests/`, and relevant `frontend/` modules prior to Phases 4–8 implementation.

---

## 1. Fully Implemented Functionality

1. **Authentication & Role-Based Access Control**
   * `backend/controllers/authController.js`, `backend/routes/authRoutes.js`
   * Email/password signup and login (`bcrypt` hashing + JWT 7-day tokens), role classes `INVESTOR`, `BUILDER`, `ADMIN`, wallet address linking (`PATCH /auth/wallet`), `GET /auth/me`, OTP-based forgot/reset password (`password_reset_otps`), admin user listing/deletion (`GET /auth/users`, `DELETE /auth/users/:id`).
   * Middleware: `authMiddleware.js` (strict JWT), `optionalAuth.js` (sets `req.user = null` on missing/invalid JWT for AI chat), `requireAdmin.js`, `rateLimit.js`.

2. **KYC Submission & Admin Verification**
   * `backend/controllers/kycController.js`, `backend/routes/kyc.js`
   * Investors submit `id_proof_type`, `id_proof_number`, `id_proof_image`, `selfie_image`; admins inspect pending KYC and mark `VERIFIED` or `REJECTED` (with `kyc_rejection_reason` and email notification).

3. **Property Listings & RERA Reference Catalogue**
   * `backend/controllers/propertyController.js`, `backend/routes/properties.js`, `backend/service/reraService.js`
   * Tables populated in `ownly_db`: `properties` (8 rows), `property_financials` (8 rows), `property_funding` (8 rows), `property_leasing` (8 rows), `property_media` (8 rows).
   * Admin `POST /properties/add` inserts across all 5 tables and triggers `createPropertyOnChain`. Public `GET /properties` and `GET /properties/:id`.
   * `reraService.js` provides an in-memory mock/reference `RERA_DATABASE` (20 Maharashtra properties) for admin search (`GET /properties/rera/search`). Note: This is a static dataset, not a live government MahaRERA API.

4. **Investments & Portfolio Tracking (Database + API)**
   * `backend/controllers/investmentController.js`, `backend/routes/investments.js`
   * Enforces `kyc_status === 'VERIFIED'`, `wallet_status === 'CONNECTED'`, `property.status === 'AVAILABLE'`, whole-token integer purchases (`Number.isInteger(tokens_to_buy) && tokens_to_buy > 0`), and sufficient `total_tokens_remaining`.
   * Records rows in `investments` and `transactions` (`type = 'INVEST'`, `status = 'SUCCESS'`), updates `property_funding`, and transitions property status to `FUNDED` when `total_tokens_remaining <= 0`.
   * Investor portfolio (`GET /investments/portfolio`) and transaction history (`GET /investments/transactions`).

5. **Rental Distributions**
   * `backend/controllers/rentalController.js`, `backend/routes/rental.js`
   * Admin `POST /rental/distribute` prevents duplicate `(property_id, month, year)`, records `rental_distributions`, inserts `transactions` (`type = 'RENTAL'`), updates `property_leasing.total_rent_distributed`, and triggers `distributeRentOnChain`.
   * Investor rental history (`GET /rental/my-income`) and property rental history (`GET /rental/history/:property_id`).

6. **Builder Portal (Verification, Projects, Milestones, Updates, Documents)**
   * `backend/controllers/builderController.js`, `backend/routes/builder.js`
   * Builder verification stored on `users` (`company_name`, `rera_number`, `gst_number`, `website`, `portfolio_url`, `builder_status`, `license_url`) with admin review (`VERIFIED` / `REJECTED`).
   * Builders submit `builder_projects`, `project_documents`, `project_milestones` (enforcing `SUM(funding_percentage) <= 100`), and `project_updates` (with `photos` JSONB).
   * Admins review projects (`APPROVED` / `REJECTED`) and complete milestones (`PATCH /builder/milestone/:milestone_id/complete`, setting `status = 'COMPLETED'` and `completed_at`).

7. **AI Chat Core & Phase 3 RAG Pipeline**
   * `backend/ai/llm.js`, `backend/ai/agent.js`, `backend/ai/systemPrompt.js`, `backend/controllers/aiController.js`, `backend/routes/ai.js`, `backend/ai/rag/*`
   * Gemini `@google/genai` client with `thoughtSignature` preservation, multi-round `loopHistory`, transient 503 fallback to `gemini-2.5-flash`, and `gemini-embedding-001` embeddings.
   * PostgreSQL session/message persistence (`ai_chat_sessions`, `ai_chat_messages`) for authenticated users; stateless `guest_history` for visitors.
   * Role-filtered RAG retrieval (`searchKnowledgeBase`) over `knowledge_documents` (3 approved documents, 21 chunks) and `knowledge_chunks`.

---

## 2. Partially Implemented Functionality

1. **Blockchain / Polygon Amoy Smart Contract Integration**
   * `backend/service/blockchainService.js`, `backend/deployedAddresses.json`
   * Deployed addresses exist for `MockINRC`, `OwnlyTreasury`, `OwnlyPool`, `OwnlyValuation`, `OwnlyExitWindow`, `OwnlyProperty`, and backend has `createPropertyOnChain` and `distributeRentOnChain` plus read helpers (`getPropertyFromChain`, `getInvestorInfoFromChain`, `getTokenBalance`).
   * **Partial aspect:** The live `properties` table in `ownly_db` does **not** yet have `on_chain_property_id` or `token_address` columns applied (they exist in `schema.sql` and `add_blockchain_columns.sql`, not in the live DB). `investInProperty` accepts a client-supplied `transaction_hash` without on-chain receipt verification.

2. **Schema Drift Between `schema.sql` and Live `ownly_db`**
   * `properties` in `schema.sql` defines `source`, `builder_project_id`, `listed_by`, `on_chain_property_id`, `token_address`, whereas the live `properties` table only has `id, title, property_type, status, size_sqft, location, developer, building_age, total_floors, amenities, rera_id, created_at, description`.
   * Note: `builderController.reviewProject` attempts `INSERT INTO properties (..., source, builder_project_id, listed_by, ...)` which will fail unless those columns are migrated or removed from the insert.

3. **Builder Verification Table (`builder_verifications`)**
   * Table exists in `schema.sql` and `ownly_db` (0 rows) with `cin_number`, `mca_check_status`, `rera_check_status`, `admin_review_status`, etc., while `builderController.js` reads/writes verification fields on `users` instead.

4. **AI Tool Catalogue (`backend/ai/tools/index.js`)**
   * Role-gating architecture (`getToolsForRole`, `getEnabledToolsForRole`, `getToolByName`) is implemented, but only `searchKnowledgeBase` is enabled; all Phase 4–7 tools are currently disabled stubs or not yet created.

---

## 3. Planned Functionality

1. **Scheduled Exit Windows & Bid-Ask Matching**
   * Mentioned in `platform-faq.md`, `investment-process.md`, and `deployedAddresses.json` (`OwnlyExitWindow`), and rendered with hardcoded `MOCK_WINDOWS` in `frontend/app/admin/sections/ExitWindowsSection.tsx`.
   * No PostgreSQL tables (`exit_windows`, exit orders) or backend `/exit` API routes exist.

2. **Fee Schedule & Tax Rules**
   * `backend/knowledge/drafts/fee-schedule-draft.md` is explicitly an unapproved draft containing no fee amounts, brokerage charges, or tax rates.
   * `property_financials.transaction_costs` stores a property-level aggregate cost; no platform exit fee percentage or GST/tax table exists.

3. **Escrow Bank Accounts & Independent Inspector Sign-Offs**
   * Mentioned in `OWNLY_AI_Knowledge_Base_Notes.pdf` (Project draft); `project_milestones.funding_percentage` and `completeMilestone` exist in DB/API, but there is no escrow ledger table, bank account record, or disbursement transaction table (`milestone completion` only sets `status = 'COMPLETED'` and returns a message).

---

## 4. Missing Functionality

1. **On-Chain / DB Token Transfer History Table:** No `token_transfers` table or backend endpoint tracks wallet-to-wallet token transfers (`transactions.type` only covers `INVEST`, `RENTAL`, `WITHDRAW`).
2. **Liabilities Table for NAV:** `property_funding.current_valuation` exists, but there is no `liabilities` or `debt` column/table on properties (so NAV calculators must accept liabilities as an optional input defaulting to `0` when none are recorded).
3. **Live RERA Government Integration:** `reraService.js` is a static local array of 20 sample records, not a live MahaRERA verification API.
4. **Live Property, Investor, Builder, and Calculator AI Tools (Phases 4–7)** and **Automated Evaluation Framework & Datasets (Phase 8)** — to be implemented next.

---

## Database Integrity Note for Phases 4–7

* All Phase 4–7 AI SQL queries will query **only** columns verified to exist in the live `ownly_db` schema (`properties`, `property_financials`, `property_funding`, `property_leasing`, `property_media`, `users`, `investments`, `transactions`, `rental_distributions`, `builder_projects`, `project_milestones`, `project_documents`, `project_updates`, `builder_verifications`).
* No unrequested tables or columns are invented. Where data does not exist in PostgreSQL (e.g., `token_transfers`, `exit_windows`, escrow bank ledger, platform exit fee/tax rates), tools and calculators clearly report that those records/policies are not configured in the live database.
