/**
 * OWNLY AI — LLM Client
 *
 * Wraps the Google Gemini SDK (@google/genai).
 * Exports a single createModel() factory so the rest of the AI layer
 * never imports the SDK directly — makes it easy to swap providers.
 *
 * Environment variables (set in root .env):
 *   GEMINI_API_KEY   — required; Gemini API key (never logged or forwarded to LLM)
 *   GEMINI_MODEL     — optional; chat-generation model, default "gemini-3.8-flash"
 *
 * Chat model (GEMINI_MODEL) is independent of the embedding model
 * (GEMINI_EMBEDDING_MODEL, see ai/rag/embedder.js). Changing one never
 * affects the other, embedding dimensions, vector storage, or RAG ingestion.
 *
 * Supported chat models (verified October 2026, ai.google.dev/gemini-api/docs):
 *   gemini-3.8-flash   (default; current stable, generateContent + function calling)
 *   gemini-3.7-flash
 *   gemini-3.6-flash
 *   gemini-3.5-flash
 *
 * The retired Gemini 1.5 / 2.0 families are no longer served by the
 * v1beta generateContent endpoint and must not be used.
 *
 * Security rules enforced here:
 *   - API key is read once from process.env and never returned, logged, or
 *     included in any prompt, response, or tool output.
 *   - Model name is validated against an allowlist so env changes cannot
 *     accidentally route to an unsupported endpoint.
 */

const { GoogleGenAI } = require('@google/genai');

// Default chat model — current stable Flash model with generateContent +
// function-calling support. Verified against ai.google.dev (October 2026).
const DEFAULT_CHAT_MODEL = 'gemini-3.8-flash';
const FALLBACK_CHAT_MODELS = [
  'gemini-2.5-flash',
  'gemini-flash-latest',
  'gemini-3-flash-preview',
  'gemini-2.5-flash-lite',
];

// ── Allowlist of chat models we explicitly support ──────────────────────────
const SUPPORTED_MODELS = new Set([
  'gemini-3.8-flash',
  'gemini-3.7-flash',
  'gemini-3.6-flash',
  'gemini-3.5-flash',
  'gemini-3-flash-preview',
  'gemini-3.1-flash-lite',
  'gemini-3.1-flash-lite-preview',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.5-pro',
  'gemini-flash-latest',
]);

/**
 * Resolve the configured chat model.
 * Reads process.env.GEMINI_MODEL at call time (not module-load time) so
 * tests and runtime config changes are honoured consistently.
 */
function resolveModel() {
  const requested = (process.env.GEMINI_MODEL || DEFAULT_CHAT_MODEL).trim();
  if (!SUPPORTED_MODELS.has(requested)) {
    console.warn(
      `[AI] GEMINI_MODEL "${requested}" is not in the supported chat-model list. ` +
      `Falling back to ${DEFAULT_CHAT_MODEL}. Supported: ${[...SUPPORTED_MODELS].join(', ')}. ` +
      'Update SUPPORTED_MODELS in backend/ai/llm.js to add new models.'
    );
    return DEFAULT_CHAT_MODEL;
  }
  return requested;
}

// ── Guard: fail fast if key is missing ──────────────────────────────────────
function getApiKey() {
  const key = process.env.GEMINI_API_KEY;
  if (!key || key === 'your_gemini_api_key_here') {
    throw new Error(
      '[AI] GEMINI_API_KEY is not set in .env. ' +
      'Obtain a key from https://aistudio.google.com and set it before starting the server.'
    );
  }
  return key;
}

// ── Lazy singleton ──────────────────────────────────────────────────────────
let _client = null;

function getClient() {
  if (!_client) {
    _client = new GoogleGenAI({ apiKey: getApiKey() });
  }
  return _client;
}

/**
 * Detect model-not-found errors from the Gemini API without ever surfacing
 * the API key or raw internal payloads. The model name itself is safe to log.
 */
function isModelNotFoundError(err) {
  const msg = String(err?.message || '');
  const status = err?.status ?? err?.code;
  return (
    status === 404 ||
    /is not found for API version/i.test(msg) ||
    /not found.*generateContent/i.test(msg) ||
    /models\/.+ is not found/i.test(msg)
  );
}

function modelNotFoundError(model, cause) {
  const err = new Error(
    `[AI] Gemini model "${model}" is not available for generateContent. ` +
    'The configured GEMINI_MODEL is retired or misspelled. ' +
    `Set GEMINI_MODEL in .env to a currently supported model ` +
    `(${[...SUPPORTED_MODELS].join(', ')}) and restart the server. ` +
    'See https://ai.google.dev/gemini-api/docs/models for the live model list.'
  );
  err.status = 503;
  err.cause = model;   // model name only — never the API key
  return err;
}

/**
 * Detect transient high-demand / 503 unavailability errors (distinct from 404).
 */
function isTransientUnavailableError(err) {
  if (isModelNotFoundError(err)) return false;
  const msg = String(err?.message || '');
  const status = err?.status ?? err?.code;
  return (
    status === 503 ||
    /UNAVAILABLE/i.test(msg) ||
    /high demand/i.test(msg)
  );
}

/**
 * Generate a response from Gemini.
 *
 * @param {object}   params
 * @param {string}   params.systemInstruction  - Role-parameterised system prompt
 * @param {Array}    params.history            - [{role, parts:[{text}]}] (already-formatted)
 * @param {string}   params.userMessage        - The latest user turn
 * @param {Array}    [params.tools]            - Gemini tool declarations (Phase 3+)
 * @returns {Promise<{text: string, toolCalls: Array|null, modelContent: object|null}>}
 */
async function generateResponse({ systemInstruction, history, userMessage, tools = [] }) {
  const client = getClient();
  const modelName = resolveModel();

  // Build contents array: history + current user turn.
  // In the tool-call loop the history already contains the user turn and
  // function responses, so userMessage may be empty — skip appending it.
  const contents = [...history];
  if (userMessage) {
    contents.push({ role: 'user', parts: [{ text: userMessage }] });
  }

  const requestConfig = {
    model: modelName,
    contents,
    config: {
      systemInstruction,
      maxOutputTokens: 1024,
      temperature: 0.2,   // Low temperature = more deterministic, less hallucination
      topP: 0.8,
    },
  };

  // Attach tools only when provided — Gemini expects [{functionDeclarations:[…]}]
  if (tools.length > 0) {
    requestConfig.config.tools = [{ functionDeclarations: tools }];
  }

  let response;
  try {
    response = await client.models.generateContent(requestConfig);
  } catch (err) {
    // Retry through fallback models if the configured model is temporarily overloaded (503).
    if (isTransientUnavailableError(err)) {
      const candidates = FALLBACK_CHAT_MODELS.filter(m => m !== modelName);
      let lastErr = err;
      for (const fallbackModel of candidates) {
        console.warn(
          `[AI] Model "${modelName}" temporarily unavailable (503). Trying fallback "${fallbackModel}".`
        );
        try {
          response = await client.models.generateContent({
            ...requestConfig,
            model: fallbackModel,
          });
          lastErr = null;
          break;
        } catch (fallbackErr) {
          lastErr = fallbackErr;
          if (!isTransientUnavailableError(fallbackErr)) break;
        }
      }
      if (lastErr) {
        console.error(
          `[AI] generateContent fallbacks failed after "${modelName}": ${lastErr?.message || 'unknown error'}`
        );
        throw lastErr;
      }
    } else if (isModelNotFoundError(err)) {
      // Log a redacted diagnostic server-side; never log or forward the API key.
      console.error(
        `[AI] generateContent failed: model "${modelName}" not found. ` +
        'Check GEMINI_MODEL against https://ai.google.dev/gemini-api/docs/models.'
      );
      throw modelNotFoundError(modelName, err);
    } else {
      console.error(
        `[AI] generateContent failed for model "${modelName}": ${err?.message || 'unknown error'}`
      );
      throw err;
    }
  }

  const candidate = response.candidates?.[0];

  if (!candidate) {
    throw new Error('[AI] Gemini returned no candidates — possible safety filter block.');
  }

  // Extract text parts
  const textParts = candidate.content?.parts
    ?.filter(p => p.text)
    .map(p => p.text)
    .join('') || '';

  // Extract function calls (tool use) — will be non-null in Phase 3+
  const functionCalls = candidate.content?.parts
    ?.filter(p => p.functionCall)
    .map(p => p.functionCall) || null;

  return {
    text: textParts,
    toolCalls: functionCalls?.length > 0 ? functionCalls : null,
    // Preserve full model Content (including thoughtSignature on functionCall parts)
    // so multi-turn tool-call loops satisfy Gemini 2.5/3.x validation.
    modelContent: candidate.content || null,
    finishReason: candidate.finishReason,
  };
}

/**
 * Count approximate tokens in a string (rough estimate for budgeting).
 * Gemini's tokeniser is not directly available; use ~4 chars/token as proxy.
 */
function estimateTokens(text) {
  return Math.ceil((text || '').length / 4);
}

module.exports = {
  generateResponse,
  estimateTokens,
  resolveModel,
  isModelNotFoundError,
  MODEL_NAME: resolveModel(),          // resolved once at load for logging/back-compat
  DEFAULT_CHAT_MODEL,
  SUPPORTED_MODELS,
};
