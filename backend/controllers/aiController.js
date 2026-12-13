/**
 * OWNLY AI — Controller
 *
 * Handles POST /ai/chat
 *
 * Request body:
 *   {
 *     message:        string   (required, 1–2000 chars)
 *     session_id?:    number   (optional, authenticated users only — resumes conversation)
 *     guest_history?: Array    (optional, visitors only — [{role:'user'|'assistant', content:string}])
 *   }
 *
 * Response:
 *   {
 *     reply:        string   — assistant markdown text
 *     session_id:   number|null
 *     tool_calls:   number   — how many tool calls were made
 *   }
 *
 * Security:
 *   - req.user comes from optionalAuth middleware (server session).
 *     The LLM never receives userId, role, email, or wallet address.
 *   - Role is derived from req.user.role, defaulting to 'VISITOR'.
 *   - guest_history is only accepted from unauthenticated callers
 *     (prevents authenticated users from injecting fake history).
 *   - session_id is only accepted from authenticated users.
 *   - Input length is bounded before it reaches the LLM.
 */

const { runAgent } = require('../ai/agent');

// ── Input validation constants ────────────────────────────────────────────────
const MAX_MESSAGE_LEN   = 2000;
const MAX_GUEST_HISTORY = 20;    // max rounds stored client-side for guests

exports.chat = async (req, res) => {
  try {
    const { message, session_id, guest_history } = req.body;

    // ── 1. Validate message ─────────────────────────────────────────────────
    if (!message || typeof message !== 'string') {
      return res.status(400).json({ error: '"message" is required and must be a string.' });
    }

    const trimmedMessage = message.trim();
    if (trimmedMessage.length === 0) {
      return res.status(400).json({ error: '"message" cannot be empty.' });
    }
    if (trimmedMessage.length > MAX_MESSAGE_LEN) {
      return res.status(400).json({
        error: `"message" exceeds the maximum length of ${MAX_MESSAGE_LEN} characters.`,
      });
    }

    // ── 2. Resolve identity from server session ─────────────────────────────
    const userId = req.user?.id || null;
    const role   = req.user?.role || 'VISITOR';

    // Allowlist of valid roles — reject anything unexpected
    const VALID_ROLES = ['INVESTOR', 'BUILDER', 'ADMIN', 'VISITOR'];
    if (!VALID_ROLES.includes(role)) {
      return res.status(403).json({ error: 'Unrecognised user role.' });
    }

    // ── 3. Resolve session ID (authenticated users only) ───────────────────
    let sessionId = null;
    if (userId && session_id) {
      const parsed = parseInt(session_id, 10);
      if (!Number.isInteger(parsed) || parsed <= 0) {
        return res.status(400).json({ error: 'Invalid session_id.' });
      }
      sessionId = parsed;
    }

    // ── 4. Resolve guest history (visitors only) ───────────────────────────
    let guestHistory = [];
    if (!userId && Array.isArray(guest_history)) {
      // Sanitise: only allow safe fields, cap length, validate role values
      guestHistory = guest_history
        .slice(-MAX_GUEST_HISTORY)
        .filter(m => m && ['user', 'assistant'].includes(m.role) && typeof m.content === 'string')
        .map(m => ({ role: m.role, content: m.content.slice(0, MAX_MESSAGE_LEN) }));
    }

    // Authenticated users must NOT supply guest_history (prevent history injection)
    if (userId && guest_history) {
      // Silently ignore — do not error, just use DB history
    }

    // ── 5. Run agent ───────────────────────────────────────────────────────
    const result = await runAgent({
      userId,
      role,
      sessionId,
      userMessage: trimmedMessage,
      guestHistory,
    });

    // ── 6. Respond ────────────────────────────────────────────────────────
    return res.json({
      reply:       result.text,
      session_id:  result.sessionId,
      tool_calls:  result.toolCallCount,
    });

  } catch (err) {
    // Distinguish known errors (e.g. session ownership) from unexpected ones
    if (err.status) {
      return res.status(err.status).json({ error: err.message });
    }

    console.error('[AI Controller] Unhandled error:', err.message);
    return res.status(500).json({
      error: 'The assistant encountered an unexpected error. Please try again.',
    });
  }
};

/**
 * GET /ai/sessions
 * Returns the authenticated user's conversation session list (id + created_at).
 */
exports.getSessions = async (req, res) => {
  try {
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: 'Authentication required.' });

    const db = require('../db');
    const result = await db.query(
      `SELECT id, role_at_creation, created_at, updated_at
       FROM ai_chat_sessions
       WHERE user_id = $1
       ORDER BY updated_at DESC
       LIMIT 20`,
      [userId]
    );
    return res.json({ sessions: result.rows });
  } catch (err) {
    console.error('[AI Controller] getSessions error:', err.message);
    return res.status(500).json({ error: 'Failed to fetch sessions.' });
  }
};

/**
 * GET /ai/sessions/:sessionId/messages
 * Returns messages for a session the authenticated user owns.
 */
exports.getSessionMessages = async (req, res) => {
  try {
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: 'Authentication required.' });

    const sessionId = parseInt(req.params.sessionId, 10);
    if (!Number.isInteger(sessionId) || sessionId <= 0) {
      return res.status(400).json({ error: 'Invalid session ID.' });
    }

    const db = require('../db');

    // Ownership check
    const sessionCheck = await db.query(
      `SELECT id FROM ai_chat_sessions WHERE id = $1 AND user_id = $2`,
      [sessionId, userId]
    );
    if (sessionCheck.rows.length === 0) {
      return res.status(403).json({ error: 'Session not found or access denied.' });
    }

    const result = await db.query(
      `SELECT id, role, content, created_at
       FROM ai_chat_messages
       WHERE session_id = $1
       ORDER BY created_at ASC`,
      [sessionId]
    );

    return res.json({ messages: result.rows });
  } catch (err) {
    console.error('[AI Controller] getSessionMessages error:', err.message);
    return res.status(500).json({ error: 'Failed to fetch messages.' });
  }
};
