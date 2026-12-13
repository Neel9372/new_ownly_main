/**
 * OWNLY AI — Optional Auth Middleware
 *
 * Same JWT verification as authMiddleware.js but does NOT reject
 * unauthenticated requests. Sets req.user = null for visitors so
 * the AI route can serve both guests and authenticated users.
 *
 * Used exclusively by the AI route. All other routes continue to
 * use the strict authMiddleware.
 */

const jwt = require('jsonwebtoken');

module.exports = (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    req.user = null;
    return next();
  }

  const token = authHeader.split(' ')[1];

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = decoded;   // { id, role }
  } catch (_err) {
    // Expired or tampered token → treat as visitor
    req.user = null;
  }

  next();
};
