const bcrypt = require("bcrypt");
const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const db = require("../db");
const emailService = require("../services/emailService");

// SIGNUP
exports.signup = async (req, res) => {
  try {
    const {
      fname, mname, lname, email, password, role,
      company_name, company_reg_id, license_url  // ← ADD THESE
    } = req.body;

    if (!fname || !lname || !email || !password) {
      return res.status(400).json({ error: "Please fill all required fields" });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const builder_status = role === "BUILDER" ? "PENDING" : "NOT_APPLICABLE";

    const result = await db.query(
      `INSERT INTO users (fname, mname, lname, email, password, role, company_name, company_reg_id, builder_status, license_url)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING id, fname, lname, email, role, builder_status, kyc_status, wallet_status`,
      [fname, mname || null, lname, email, hashedPassword, role || "INVESTOR",
        company_name || null, company_reg_id || null, builder_status, role === "BUILDER" ? license_url || null : null]  // ← ADD THESE
    );

    const newUser = result.rows[0];

    // Trigger welcome email notification asynchronously
    emailService.sendWelcomeEmail(newUser).catch(err => {
      console.error("Non-blocking error in sendWelcomeEmail:", err);
    });

    res.json({ message: "Account created successfully", user: newUser });

  } catch (err) {
    console.error(err);
    if (err.code === "23505") {
      return res.status(400).json({ error: "Email already exists" });
    }
    res.status(500).json({ error: "Signup failed" });
  }
};

// LOGIN
exports.login = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: "Email and password required" });
    }

    const result = await db.query(
      `SELECT * FROM users WHERE email = $1`, [email]
    );

    if (result.rows.length === 0) {
      return res.status(400).json({ error: "User not found" });
    }

    const user = result.rows[0];
    const isMatch = await bcrypt.compare(password, user.password);

    if (!isMatch) {
      return res.status(400).json({ error: "Invalid password" });
    }

    // Check builder approval status
    if (user.role === "BUILDER") {
      if (user.builder_status === "PENDING") {
        return res.status(403).json({ error: "Your account is pending verification. Please wait for admin approval." });
      }
      if (user.builder_status === "REJECTED") {
        return res.status(403).json({ error: "Your registration request was rejected by the admin." });
      }
    }

    const token = jwt.sign(
      { id: user.id, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: "7d" }
    );

    res.json({
      message: "Login successful",
      token,
      user: {
        id: user.id,
        fname: user.fname,
        lname: user.lname,
        email: user.email,
        role: user.role,
        wallet_status: user.wallet_status,
        kyc_status: user.kyc_status,
        kyc_rejection_reason: user.kyc_rejection_reason,
        builder_status: user.builder_status,
      },
    });

  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Login failed" });
  }
};

// CONNECT WALLET
exports.connectWallet = async (req, res) => {
  try {
    const { wallet_address } = req.body;
    const user_id = req.user.id;

    if (!wallet_address) {
      return res.status(400).json({ error: "Wallet address required" });
    }

    // Unlink wallet address from any previous account if present
    await db.query(
      `UPDATE users 
       SET wallet_address = NULL, wallet_status = 'NOT_CONNECTED'
       WHERE wallet_address = $1 AND id != $2`,
      [wallet_address, user_id]
    );

    const result = await db.query(
      `UPDATE users 
       SET wallet_address = $1, wallet_status = 'CONNECTED'
       WHERE id = $2
       RETURNING id, fname, email, wallet_address, wallet_status`,
      [wallet_address, user_id]
    );

    res.json({
      message: "Wallet connected successfully",
      user: result.rows[0],
    });

  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Wallet connection failed" });
  }
};


// GET CURRENT USER
exports.getMe = async (req, res) => {
  try {
    const result = await db.query(
      `SELECT id, fname, mname, lname, email, role, 
              wallet_address, wallet_status, kyc_status, kyc_rejection_reason, created_at
       FROM users WHERE id = $1`,
      [req.user.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "User not found" });
    }

    res.json({ user: result.rows[0] });

  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to fetch user data" });
  }
};

// GET ALL USERS (Admin)
exports.getAllUsers = async (req, res) => {
  try {
    const result = await db.query(
      `SELECT id, fname, lname, email, role, kyc_status, wallet_status, wallet_address, created_at 
       FROM users 
       ORDER BY created_at DESC`
    );
    res.json({ users: result.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to fetch all users" });
  }
};

// REMOVE USER (Admin)
exports.removeUser = async (req, res) => {
  try {
    const { id } = req.params;
    await db.query(`DELETE FROM users WHERE id = $1`, [id]);
    res.json({ message: "User deleted successfully" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to delete user" });
  }
};

// ── Password reset constants ────────────────────────────────────────────────
const RESET_OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes (matches email template)
const RESET_OTP_MAX_ATTEMPTS = 5;
// Same strength rule enforced client-side on signup/login
const PASSWORD_STRENGTH_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/;
// Generic message used for every reset failure — avoids account enumeration
const RESET_FAILURE_MESSAGE = "Invalid or expired reset code. Please request a new one.";

// FORGOT PASSWORD
exports.forgotPassword = async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) {
      return res.status(400).json({ error: "Email is required" });
    }

    const userCheck = await db.query(`SELECT id, fname, lname, email FROM users WHERE email = $1`, [email]);
    if (userCheck.rows.length === 0) {
      // Return success to avoid email enumeration while not sending email
      return res.json({ message: "If that email exists in our system, a password reset email has been sent." });
    }

    const user = userCheck.rows[0];

    // Cryptographically strong 6-digit OTP (Math.random is not CSPRNG)
    const resetOTP = crypto.randomInt(100000, 1000000).toString();
    const otpHash = await bcrypt.hash(resetOTP, 10);

    // Invalidate any previously issued codes for this user
    await db.query(
      `DELETE FROM password_reset_otps WHERE user_id = $1`,
      [user.id]
    );
    await db.query(
      `INSERT INTO password_reset_otps (user_id, otp_hash, expires_at)
       VALUES ($1, $2, $3)`,
      [user.id, otpHash, new Date(Date.now() + RESET_OTP_TTL_MS)]
    );

    // Asynchronously send reset email (contains the OTP, never the response)
    emailService.sendPasswordResetEmail(user, resetOTP).catch(err => {
      console.error("Non-blocking error in sendPasswordResetEmail:", err);
    });

    res.json({
      message: "If that email exists in our system, a password reset email has been sent.",
      // NOTE: OTP is intentionally NOT returned here.
      // It is sent via email only. Do not re-add otp to this response.
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Forgot password request failed" });
  }
};

// RESET PASSWORD — requires the emailed OTP to be verified server-side
exports.resetPassword = async (req, res) => {
  try {
    const { email, otp, password } = req.body;
    if (!email || !otp || !password) {
      return res.status(400).json({ error: "Email, reset code and new password are required" });
    }

    if (typeof otp !== "string" || !/^\d{6}$/.test(otp.trim())) {
      return res.status(400).json({ error: RESET_FAILURE_MESSAGE });
    }

    if (!PASSWORD_STRENGTH_REGEX.test(password)) {
      return res.status(400).json({
        error: "Password must be at least 8 characters and include uppercase, lowercase, a number and a symbol.",
      });
    }

    // Look up user — same generic failure for unknown emails
    const userCheck = await db.query(`SELECT id, fname, lname, email FROM users WHERE email = $1`, [email]);
    if (userCheck.rows.length === 0) {
      return res.status(400).json({ error: RESET_FAILURE_MESSAGE });
    }
    const user = userCheck.rows[0];

    // Latest unused, unexpired code for this user
    const codeCheck = await db.query(
      `SELECT id, otp_hash, attempts, max_attempts
       FROM password_reset_otps
       WHERE user_id = $1 AND used_at IS NULL AND expires_at > NOW()
       ORDER BY created_at DESC
       LIMIT 1`,
      [user.id]
    );
    if (codeCheck.rows.length === 0) {
      return res.status(400).json({ error: RESET_FAILURE_MESSAGE });
    }
    const resetCode = codeCheck.rows[0];

    if (resetCode.attempts >= resetCode.max_attempts) {
      await db.query(`DELETE FROM password_reset_otps WHERE id = $1`, [resetCode.id]);
      return res.status(400).json({ error: "Too many failed attempts. Please request a new code." });
    }

    const isMatch = await bcrypt.compare(otp.trim(), resetCode.otp_hash);
    if (!isMatch) {
      await db.query(
        `UPDATE password_reset_otps SET attempts = attempts + 1 WHERE id = $1`,
        [resetCode.id]
      );
      return res.status(400).json({ error: RESET_FAILURE_MESSAGE });
    }

    // Mark code used BEFORE changing the password (one-time use, race-safe enough:
    // a second concurrent verify finds used_at set and fails).
    const consumed = await db.query(
      `UPDATE password_reset_otps SET used_at = NOW()
       WHERE id = $1 AND used_at IS NULL
       RETURNING id`,
      [resetCode.id]
    );
    if (consumed.rows.length === 0) {
      return res.status(400).json({ error: RESET_FAILURE_MESSAGE });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    await db.query(
      `UPDATE users SET password = $1 WHERE id = $2`,
      [hashedPassword, user.id]
    );

    // Remove any other outstanding codes for this user
    await db.query(
      `DELETE FROM password_reset_otps WHERE user_id = $1 AND used_at IS NULL`,
      [user.id]
    );

    // Asynchronously send confirmation email
    emailService.sendPasswordResetSuccessEmail(user).catch(err => {
      console.error("Non-blocking error in sendPasswordResetSuccessEmail:", err);
    });

    res.json({ message: "Password updated successfully" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Password reset failed" });
  }
};