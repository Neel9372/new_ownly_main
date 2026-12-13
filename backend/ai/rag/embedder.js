/**
 * OWNLY RAG — Embeddings
 *
 * Wraps the Google Gemini embeddings API (`models.embedContent`) using the
 * same @google/genai SDK the chat layer already depends on — no new
 * dependencies, no separate service.
 *
 * Environment variables (set in root .env — see .env.example):
 *   GEMINI_API_KEY          — required; shared with ai/llm.js (never logged)
 *   GEMINI_EMBEDDING_MODEL  — optional; defaults to "text-embedding-004"
 *
 * Security rules (same as ai/llm.js):
 *   - API key is read once from process.env, never logged, returned,
 *     or included in any prompt/tool output.
 *
 * Contract:
 *   embedTexts(texts) → Promise<number[][]>   (same order as input)
 *   Every returned vector is non-empty and of identical length.
 */

const { GoogleGenAI } = require('@google/genai');

const DEFAULT_EMBEDDING_MODEL = 'gemini-embedding-001';

const SUPPORTED_EMBEDDING_MODELS = new Set([
  'gemini-embedding-001',
  'gemini-embedding-2',
  'gemini-embedding-2-preview',
]);

const EMBEDDING_MODEL = (() => {
  const requested = (process.env.GEMINI_EMBEDDING_MODEL || DEFAULT_EMBEDDING_MODEL).trim();
  if (!SUPPORTED_EMBEDDING_MODELS.has(requested)) {
    console.warn(
      `[AI] GEMINI_EMBEDDING_MODEL "${requested}" is not in the supported list. ` +
      `Falling back to ${DEFAULT_EMBEDDING_MODEL}. Update SUPPORTED_EMBEDDING_MODELS in ai/rag/embedder.js to add models.`
    );
    return DEFAULT_EMBEDDING_MODEL;
  }
  return requested;
})();

// Maximum texts sent per embedContent call (keeps request bodies small).
const BATCH_SIZE = 16;

function getApiKey() {
  const key = process.env.GEMINI_API_KEY;
  if (!key || key === 'your_gemini_api_key_here') {
    throw new Error(
      '[AI] GEMINI_API_KEY is not set in .env. ' +
      'Obtain a key from https://aistudio.google.com and set it before running ingestion.'
    );
  }
  return key;
}

let _client = null;
function getClient() {
  if (!_client) _client = new GoogleGenAI({ apiKey: getApiKey() });
  return _client;
}

/**
 * Embed an array of texts. Returns one vector per input, in input order.
 * @param {string[]} texts
 * @returns {Promise<number[][]>}
 */
async function embedTexts(texts) {
  if (!Array.isArray(texts) || texts.length === 0) return [];

  for (const t of texts) {
    if (typeof t !== 'string' || t.trim() === '') {
      throw new Error('[AI] embedTexts: all inputs must be non-empty strings.');
    }
  }

  const client = getClient();
  const vectors = [];

  for (let i = 0; i < texts.length; i += BATCH_SIZE) {
    const batch = texts.slice(i, i + BATCH_SIZE);
    const response = await client.models.embedContent({
      model: EMBEDDING_MODEL,
      contents: batch,
    });

    const embeddings = response?.embeddings;
    if (!Array.isArray(embeddings) || embeddings.length !== batch.length) {
      throw new Error(
        `[AI] embedContent returned ${embeddings?.length ?? 0} embeddings for a batch of ${batch.length}.`
      );
    }

    for (const [idx, e] of embeddings.entries()) {
      const values = e?.values;
      if (!Array.isArray(values) || values.length === 0 || values.some(v => typeof v !== 'number')) {
        throw new Error(`[AI] embedContent returned an invalid embedding at batch index ${idx}.`);
      }
      vectors.push(values);
    }
  }

  // Dimension consistency check across batches
  const dim = vectors[0].length;
  if (vectors.some(v => v.length !== dim)) {
    throw new Error('[AI] embedTexts: inconsistent embedding dimensions returned.');
  }

  return vectors;
}

module.exports = { embedTexts, EMBEDDING_MODEL };
