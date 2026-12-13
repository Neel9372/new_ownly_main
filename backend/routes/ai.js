/**
 * OWNLY AI — Routes
 *
 * POST   /ai/chat                          — send a message (visitors + auth users)
 * GET    /ai/sessions                      — list user's sessions (auth only)
 * GET    /ai/sessions/:sessionId/messages  — fetch session messages (auth only, owner only)
 */

const express       = require('express');
const router        = express.Router();
const optionalAuth  = require('../middleware/optionalAuth');
const authMiddleware = require('../middleware/authMiddleware');
const rateLimit     = require('../middleware/rateLimit');
const { chat, getSessions, getSessionMessages } = require('../controllers/aiController');

// Cap unauthenticated Gemini spend: 20 messages / 5 min / IP for guests,
// 60 / 5 min for authenticated users (same IP bucket is fine at current scale).
const chatLimiter = rateLimit({
  name: 'ai-chat',
  windowMs: 5 * 60 * 1000,
  max: 60,
  message: 'You are sending messages too quickly. Please pause and try again shortly.',
});

// Public + authenticated: visitors get VISITOR role, auth users get their real role
router.post('/chat', chatLimiter, optionalAuth, chat);

// Authenticated only
router.get('/sessions',                        authMiddleware, getSessions);
router.get('/sessions/:sessionId/messages',    authMiddleware, getSessionMessages);

module.exports = router;
