const nodemailer = require("nodemailer");
require("dotenv").config({ path: "../.env" });

const smtpHost = process.env.SMTP_HOST || "smtp.gmail.com";
const smtpPort = parseInt(process.env.SMTP_PORT, 10) || 587;
const smtpUser = process.env.SMTP_USER || process.env.SENDER_EMAIL;
const smtpPass = (process.env.SMTP_PASS || process.env.SMTP_APP_PASSWORD || "").replace(/\s+/g, "");
const defaultFrom = process.env.SMTP_FROM || `"OWNLY Real Estate" <${smtpUser}>`;

const transporter = nodemailer.createTransport({
  host: smtpHost,
  port: smtpPort,
  secure: smtpPort === 465, // true for 465, false for other ports
  auth: {
    user: smtpUser,
    pass: smtpPass,
  },
  tls: {
    rejectUnauthorized: false
  }
});

async function verifySMTP() {
  if (!smtpUser || !smtpPass) {
    console.warn("⚠️ [SMTP Warning]: SMTP_USER or SMTP_PASS environment variables are missing. Email sending may fail.");
    return false;
  }

  try {
    await transporter.verify();
    console.log("✅ [SMTP Success]: Connection established successfully and transporter ready.");
    return true;
  } catch (error) {
    console.error("❌ [SMTP Error]: Failed to connect to SMTP server:", error.message);
    console.warn("ℹ️ The backend will continue running without active SMTP.");
    return false;
  }
}

module.exports = {
  transporter,
  verifySMTP,
  defaultFrom,
  smtpUser
};
