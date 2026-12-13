const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });

const express = require("express");
const cors    = require("cors");

if (!process.env.JWT_SECRET) throw new Error("JWT_SECRET is not set in .env");

const app = express();

// ── Middleware ─────────────────────────────────────────────────────────────
app.use(cors());
app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ limit: "50mb", extended: true }));

// ── DB & SMTP startup (skipped in test environment) ────────────────────────
if (process.env.NODE_ENV !== "test") {
  const db = require("./db");
  const { verifySMTP } = require("./config/mail");

  db.query("SELECT NOW()")
    .then(res => console.log("DB Connected:", res.rows))
    .catch(err => console.error("DB Error:", err));

  verifySMTP();
}

// ── Routes ─────────────────────────────────────────────────────────────────
const authRoutes       = require("./routes/authRoutes");
const kycRoutes        = require("./routes/kyc");
const propertyRoutes   = require("./routes/properties");
const builderRoutes    = require("./routes/builder");
const investmentRoutes = require("./routes/investments");
const rentalRoutes     = require("./routes/rental");
const aiRoutes         = require("./routes/ai");

app.use(authRoutes);
app.use("/kyc",         kycRoutes);
app.use("/properties",  propertyRoutes);
app.use("/builder",     builderRoutes);
app.use("/investments", investmentRoutes);
app.use("/rental",      rentalRoutes);
app.use("/ai",          aiRoutes);

// Health-check
app.get("/test", (_req, res) => res.json({ message: "API working" }));

// ── Export the Express app for testing ────────────────────────────────────
// Tests import `app` directly and pass it to supertest.
// listen() is only called when this file is the process entry-point.
module.exports = app;

if (require.main === module) {
  app.listen(5000, () => console.log("Server running on port 5000"));
}
