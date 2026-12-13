const express = require("express");
const router = express.Router();
const authMiddleware = require("../middleware/authMiddleware");
const rateLimit = require("../middleware/rateLimit");
const {
  signup,
  login,
  connectWallet,
  getMe,
  getAllUsers,
  removeUser,
  forgotPassword,
  resetPassword,
} = require("../controllers/authController");

// Brute-force protection for credential + reset endpoints (in-memory, per IP)
const loginLimiter = rateLimit({
  name: "auth-login", windowMs: 15 * 60 * 1000, max: 20,
  message: "Too many login attempts. Please try again later.",
});
const signupLimiter = rateLimit({
  name: "auth-signup", windowMs: 60 * 60 * 1000, max: 10,
  message: "Too many signup attempts. Please try again later.",
});
const forgotLimiter = rateLimit({
  name: "auth-forgot", windowMs: 15 * 60 * 1000, max: 5,
  message: "Too many password reset requests. Please try again later.",
});
const resetLimiter = rateLimit({
  name: "auth-reset", windowMs: 15 * 60 * 1000, max: 10,
  message: "Too many password reset attempts. Please try again later.",
});

router.post("/auth/signup", signupLimiter, signup);
router.post("/auth/login", loginLimiter, login);
router.post("/auth/forgot-password", forgotLimiter, forgotPassword);
router.post("/auth/reset-password", resetLimiter, resetPassword);
router.patch("/auth/wallet", authMiddleware, connectWallet);
router.get("/auth/me", authMiddleware, getMe);

// Admin Routes
const requireAdmin = require("../middleware/requireAdmin");
router.get("/auth/users", authMiddleware, requireAdmin, getAllUsers);
router.delete("/auth/users/:id", authMiddleware, requireAdmin, removeUser);

module.exports = router;