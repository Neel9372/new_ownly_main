const { transporter, defaultFrom } = require("../config/mail");
const templates = require("../templates/emailTemplates");

/**
 * Base helper to send email safely without throwing unhandled exceptions.
 */
async function sendEmail({ to, subject, html }) {
  if (!to) {
    console.warn("⚠️ [EmailService Warning]: No recipient email provided. Skipping email send.");
    return { success: false, error: "No recipient email provided" };
  }

  try {
    const mailOptions = {
      from: defaultFrom,
      to,
      subject,
      html,
    };

    const info = await transporter.sendMail(mailOptions);
    console.log(`📧 [EmailService Sent]: "${subject}" sent to ${to} (Message ID: ${info.messageId})`);
    return { success: true, messageId: info.messageId };
  } catch (error) {
    console.error(`❌ [EmailService Error]: Failed sending "${subject}" to ${to}:`, error.message);
    return { success: false, error: error.message };
  }
}

// 1. Welcome Email
exports.sendWelcomeEmail = async (user) => {
  if (!user || !user.email) return;
  const html = templates.welcomeTemplate(user);
  return await sendEmail({
    to: user.email,
    subject: "Welcome to OWNLY Real Estate Platform",
    html,
  });
};

// 2. OTP Verification Email
exports.sendOTPEmail = async (user, otp) => {
  const email = typeof user === "string" ? user : user?.email;
  const userObj = typeof user === "string" ? { email } : user;
  if (!email) return;
  const html = templates.otpTemplate(userObj, otp);
  return await sendEmail({
    to: email,
    subject: `Your Verification Code: ${otp} - OWNLY`,
    html,
  });
};

// 3. Password Reset Request Email
exports.sendPasswordResetEmail = async (user, resetTokenOrOTP) => {
  if (!user || !user.email) return;
  const html = templates.passwordResetTemplate(user, resetTokenOrOTP);
  return await sendEmail({
    to: user.email,
    subject: "Password Reset Request - OWNLY",
    html,
  });
};

// 4. Password Reset Success Email
exports.sendPasswordResetSuccessEmail = async (user) => {
  if (!user || !user.email) return;
  const html = templates.passwordResetSuccessTemplate(user);
  return await sendEmail({
    to: user.email,
    subject: "Password Updated Successfully - OWNLY",
    html,
  });
};

// 5. KYC Approved Email
exports.sendKYCApprovedEmail = async (user) => {
  if (!user || !user.email) return;
  const html = templates.kycApprovedTemplate(user);
  return await sendEmail({
    to: user.email,
    subject: "KYC Verification Approved - OWNLY",
    html,
  });
};

// 6. KYC Rejected Email
exports.sendKYCRejectedEmail = async (user, reason) => {
  if (!user || !user.email) return;
  const html = templates.kycRejectedTemplate(user, reason);
  return await sendEmail({
    to: user.email,
    subject: "KYC Verification Update - OWNLY",
    html,
  });
};

// 7. Builder Approved Email
exports.sendBuilderApprovedEmail = async (user) => {
  if (!user || !user.email) return;
  const html = templates.builderApprovedTemplate(user);
  return await sendEmail({
    to: user.email,
    subject: "Builder Verification Approved - OWNLY",
    html,
  });
};

// 8. Builder Rejected Email
exports.sendBuilderRejectedEmail = async (user, reason) => {
  if (!user || !user.email) return;
  const html = templates.builderRejectedTemplate(user, reason);
  return await sendEmail({
    to: user.email,
    subject: "Builder Verification Update - OWNLY",
    html,
  });
};

// 9. Investment Confirmation Email
exports.sendInvestmentConfirmationEmail = async (user, details) => {
  if (!user || !user.email) return;
  const html = templates.investmentConfirmationTemplate(user, details);
  return await sendEmail({
    to: user.email,
    subject: `Investment Confirmation - ${details.propertyTitle || "OWNLY"}`,
    html,
  });
};

// 10. Builder Project Approved Email
exports.sendProjectApprovedEmail = async (user, project) => {
  if (!user || !user.email) return;
  const html = templates.projectApprovedTemplate(user, project);
  return await sendEmail({
    to: user.email,
    subject: `Project Proposal Approved: ${project.title} - OWNLY`,
    html,
  });
};

// 11. Builder Project Rejected Email
exports.sendProjectRejectedEmail = async (user, project, reason) => {
  if (!user || !user.email) return;
  const html = templates.projectRejectedTemplate(user, project, reason);
  return await sendEmail({
    to: user.email,
    subject: `Project Proposal Update: ${project.title} - OWNLY`,
    html,
  });
};

exports.sendEmail = sendEmail;
