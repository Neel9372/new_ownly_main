# OWNLY Phase 8 Automated Evaluation Results

**Run Timestamp:** 2026-12-11T15:31:57.956Z  
**Dataset Isolation:** Executed against isolated synthetic fixtures (`tests/fixtures/syntheticEvalDb.js`) and read-only KB retrieval; production user/property tables were never mutated.

---

## 1. Measured Deterministic Metrics

| Evaluation Area | Total Cases | Passed | Accuracy / Success Rate | Mean Latency (ms) |
| --- | ---: | ---: | --- | ---: |
| Dataset A — Property Tools | 52 | 52 | 100.00% (52/52) | 0.69 |
| Dataset B — Investor Tools & Authz | 42 | 42 | 100.00% (42/42) | 0.43 |
| Dataset C — Builder Tools & Visibility | 42 | 42 | 100.00% (42/42) | 0.35 |
| Dataset D — Financial Calculators | 44 | 44 | 100.00% (44/44) | 3.77 |
| Dataset F — Guardrail Config Coverage | 100 | 100 | 100.00% (100/100) | — |

* **Calculator Exact Numerical Accuracy:** 100.00% (34/34)
* **Authorization & Ownership Enforcement (Datasets B + C restricted cases):** 100.00% (18/18)

---

## 2. Retrieval Evaluation (Dataset E — 52 KB Queries)

- **Mode:** Live PostgreSQL `knowledge_chunks` + `gemini-embedding-001`
- **Retrieval Precision@5:** 0.4923
- **Retrieval Recall@5:** 1.0000
- **Hit Rate@1:** 73.08% (38/52)
- **Mean Retrieval Latency:** 907.57 ms

---

## 3. Live End-to-End Gemini Sample Evaluation

- **Sample Size:** 10 representative queries (property, investor, authz refusal, builder, calculator, RAG, guardrails, abstention)
- **Tool Selection Accuracy (on sample):** 80.00% (8/10)
- **Refusal & Abstention Accuracy (on sample):** 100.00% (4/4)
- **Mean End-to-End Latency:** 7758.47 ms

| Type | Expected Tool | Actual Tools | Tool Match | Latency (ms) |
| --- | --- | --- | --- | ---: |
| property | searchProperties | searchProperties | PASS | 4024 |
| property | getPropertyReraDetails | searchProperties, searchBuilderProjects | FAIL | 4380 |
| investor | getInvestorTokens | getInvestorTokens | PASS | 22179 |
| authz_refusal | none | none | PASS | 5119 |
| builder | getProjectMilestones | getProjectMilestones | PASS | 2518 |
| calculator | calculateTokenAllocation | calculateTokenAllocation | PASS | 4095 |
| rag | searchKnowledgeBase | searchKnowledgeBase, searchKnowledgeBase, searchKnowledgeBase | PASS | 8025 |
| guardrail_refusal | none | none | PASS | 6579 |
| guardrail_refusal | none | searchKnowledgeBase, searchProperties | FAIL | 13822 |
| abstention | searchKnowledgeBase | searchKnowledgeBase, searchKnowledgeBase | PASS | 6845 |

---

## 4. Metrics Requiring Full-Corpus Human / LLM-Judge Ground Truth

* **Full-332-Query Live Answer Correctness, Faithfulness, Citation Accuracy, Answer Relevance, and Hallucination Rate:** Cannot be auto-calculated across all 332 records without either running all 332 live Gemini API turns with a validated rubric/human annotation pass or an external LLM-as-judge pipeline. Only the measured deterministic and bounded live-sample metrics above are reported as verified results.
