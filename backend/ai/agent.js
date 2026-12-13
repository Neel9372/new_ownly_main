/**
 * OWNLY AI — Agent Executor
 *
 * Orchestrates a single conversation turn:
 *   1. Resolve role and tool catalogue
 *   2. Load persisted history (authenticated users) or use in-request history
 *   3. Call Gemini (with tool declarations in Phase 3+)
 *   4. Execute any tool calls in a bounded loop (max MAX_TOOL_CALLS)
 *   5. Persist the new user + assistant messages (authenticated only)
 *   6. Return the final text response
 *
 * Security invariants (enforced here, not in the prompt):
 *   - userId / role always come from req.user (server session), never from args
 *   - Tool execution passes the server-side context; tool args from the LLM
 *     are validated inside each tool before any DB access
 *   - No raw DB rows are returned — tools return formatted strings
 *   - Credential fields (password, private keys, SMTP) are never queried
 */

const { generateResponse } = require('./llm');
const { buildSystemPrompt } = require('./systemPrompt');
const { getEnabledToolsForRole, getToolByName } = require('./tools/index');
const db = require('../db');

const MAX_TOOL_CALLS = 8;

// ── Session helpers ────────────────────────────────────────────────────────────

/**
 * Create a new chat session in the DB for an authenticated user.
 * Guest sessions are not persisted server-side.
 */
async function createSession(userId, role) {
  const result = await db.query(
    `INSERT INTO ai_chat_sessions (user_id, role_at_creation)
     VALUES ($1, $2)
     RETURNING id`,
    [userId, role]
  );
  return result.rows[0].id;
}

/**
 * Validate that a session belongs to the requesting user.
 * Returns the session row or null.
 */
async function validateSession(sessionId, userId) {
  const result = await db.query(
    `SELECT id, user_id, role_at_creation
     FROM ai_chat_sessions
     WHERE id = $1 AND user_id = $2`,
    [sessionId, userId]
  );
  return result.rows[0] || null;
}

/**
 * Load message history for a session, capped to the last N turns (pairs).
 * Returns rows sorted oldest-first so they can be fed directly to Gemini.
 */
async function loadHistory(sessionId, maxTurns = 10) {
  if (!sessionId) return [];
  const result = await db.query(
    `SELECT role, content
     FROM ai_chat_messages
     WHERE session_id = $1
     ORDER BY created_at DESC
     LIMIT $2`,
    [sessionId, maxTurns * 2]   // *2 = user+assistant pairs
  );
  // Reverse so oldest is first
  return result.rows.reverse();
}

/**
 * Persist a single message turn.
 */
async function saveMessage(sessionId, role, content, toolCalls = null) {
  if (!sessionId) return;    // Guest — no persistence
  await db.query(
    `INSERT INTO ai_chat_messages (session_id, role, content, tool_calls)
     VALUES ($1, $2, $3, $4)`,
    [sessionId, role, content, toolCalls ? JSON.stringify(toolCalls) : null]
  );
  // Touch updated_at on the session
  await db.query(
    `UPDATE ai_chat_sessions SET updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
    [sessionId]
  );
}

// ── Gemini history format ──────────────────────────────────────────────────────

/**
 * Convert DB message rows to the Gemini contents array format.
 * Gemini requires: [{role: 'user'|'model', parts: [{text: '...'}]}]
 */
function toGeminiHistory(rows) {
  return rows.map(row => ({
    role: row.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: row.content }],
  }));
}

// ── Main agent entry point ─────────────────────────────────────────────────────

/**
 * Run one conversation turn through the OWNLY agent.
 *
 * @param {object} params
 * @param {number|null}  params.userId      - From req.user.id (null = visitor)
 * @param {string}       params.role        - From req.user.role or 'VISITOR'
 * @param {number|null}  params.sessionId   - Existing session ID, or null to create
 * @param {string}       params.userMessage - The user's current message
 * @param {Array}        params.guestHistory - For visitors: [{role,content}] from client
 *
 * @returns {Promise<{
 *   text: string,
 *   sessionId: number|null,
 *   toolCallCount: number,
 *   finishReason: string
 * }>}
 */
async function runAgent({ userId, role, sessionId, userMessage, guestHistory = [] }) {
  // ── 1. Resolve or create session ───────────────────────────────────────────
  let activeSessionId = sessionId;

  if (userId) {
    // Authenticated path
    if (activeSessionId) {
      // Validate ownership — prevent session hijacking
      const session = await validateSession(activeSessionId, userId);
      if (!session) {
        throw Object.assign(new Error('Session not found or does not belong to you.'), { status: 403 });
      }
    } else {
      // Create a new session
      activeSessionId = await createSession(userId, role);
    }
  } else {
    // Guest path — no server-side session
    activeSessionId = null;
  }

  // ── 2. Load history ────────────────────────────────────────────────────────
  let history;
  if (userId && activeSessionId) {
    const rows = await loadHistory(activeSessionId, 10);
    history = toGeminiHistory(rows);
  } else {
    // Guest: use history supplied by client (already in Gemini format)
    history = guestHistory.map(m => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));
  }

  // ── 3. Build prompt and tool list ─────────────────────────────────────────
  const systemInstruction = buildSystemPrompt(role);

  // Phase 3: declare only tools with real implementations (enabled === true).
  // Gemini decides per-message whether to call them — tools are never forced.
  const toolDeclarations = getEnabledToolsForRole(role).map(t => t.declaration);

  // ── 4. Persist user message (authenticated only) ──────────────────────────
  if (userId && activeSessionId) {
    await saveMessage(activeSessionId, 'user', userMessage);
  }

  // ── 5. First Gemini call ──────────────────────────────────────────────────
  let response = await generateResponse({
    systemInstruction,
    history,
    userMessage,
    tools: toolDeclarations,
  });

  // ── 6. Tool-call loop (Phase 3+) ─────────────────────────────────────────
  // Gemini may respond with function calls instead of text; execute them
  // (max MAX_TOOL_CALLS rounds) and feed results back until it answers.
  let toolCallCount = 0;
  const toolCallLog = [];
  const loopHistory = [
    ...history,
    { role: 'user', parts: [{ text: userMessage }] },
  ];

  while (response.toolCalls && toolCallCount < MAX_TOOL_CALLS) {
    toolCallCount++;
    const functionResponses = [];

    for (const call of response.toolCalls) {
      // Look up tool — role check is inside getToolByName
      const tool = getToolByName(call.name, role);

      let toolResult;
      if (!tool) {
        toolResult = { ok: false, error: `Tool "${call.name}" is not available for your role.` };
      } else {
        try {
          toolResult = await tool.execute(call.args || {}, { userId, role, db });
        } catch (err) {
          console.error(`[Agent] Tool "${call.name}" threw:`, err.message);
          toolResult = { ok: false, error: 'Tool encountered an internal error.' };
        }
      }

      // Slim persistence log — full tool payloads (e.g. retrieved document
      // excerpts) are fed to the model but never written to chat history.
      const logEntry = { name: call.name, ok: toolResult.ok === true };
      if (!logEntry.ok) logEntry.error = toolResult.error || 'Tool failed.';
      else if (toolResult.data && typeof toolResult.data.found === 'number') {
        logEntry.found = toolResult.data.found;
      }
      toolCallLog.push(logEntry);
      functionResponses.push({
        functionResponse: {
          name: call.name,
          response: toolResult,
        },
      });
    }

    // Preserve the exact model Content (including thoughtSignature) so
    // multi-turn tool calls pass Gemini validation, and accumulate turns.
    const modelTurn = response.modelContent?.parts?.length
      ? { role: response.modelContent.role || 'model', parts: response.modelContent.parts }
      : { role: 'model', parts: response.toolCalls.map(c => ({ functionCall: c })) };

    loopHistory.push(modelTurn, { role: 'user', parts: functionResponses });

    // Feed tool results back into Gemini as a function-response turn
    response = await generateResponse({
      systemInstruction,
      history: loopHistory,
      userMessage: '',    // Empty — loopHistory contains everything
      tools: toolDeclarations,
    });
  }

  const finalText = response.text || 'I was unable to generate a response. Please try again.';

  // ── 7. Persist assistant message (authenticated only) ─────────────────────
  if (userId && activeSessionId) {
    await saveMessage(
      activeSessionId,
      'assistant',
      finalText,
      toolCallLog.length > 0 ? toolCallLog : null
    );
  }

  return {
    text: finalText,
    sessionId: activeSessionId,
    toolCallCount,
    finishReason: response.finishReason || 'STOP',
  };
}

module.exports = { runAgent, createSession, validateSession };
