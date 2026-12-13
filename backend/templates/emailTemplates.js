/**
 * OWNLY Brand Email Templates
 * Brand Colors:
 * - Forest Green: #244E37
 * - Cream: #F6F4EF
 * - Gold: #C68132
 * - Dark Charcoal: #1F2937
 */

const baseLayout = (title, contentHTML) => `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${title}</title>
  <style>
    body {
      margin: 0;
      padding: 0;
      background-color: #F6F4EF;
      font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif;
      color: #1F2937;
      -webkit-font-smoothing: antialiased;
    }
    .wrapper {
      width: 100%;
      background-color: #F6F4EF;
      padding: 30px 0;
    }
    .container {
      max-width: 600px;
      margin: 0 auto;
      background-color: #FFFFFF;
      border-radius: 12px;
      overflow: hidden;
      box-shadow: 0 4px 15px rgba(0, 0, 0, 0.05);
      border: 1px solid #E5E7EB;
    }
    .header {
      background-color: #244E37;
      padding: 28px 20px;
      text-align: center;
    }
    .header-logo {
      font-size: 28px;
      font-weight: 800;
      color: #F6F4EF;
      letter-spacing: 3px;
      text-decoration: none;
      margin: 0;
    }
    .header-tagline {
      font-size: 12px;
      color: #C68132;
      letter-spacing: 1.5px;
      text-transform: uppercase;
      margin-top: 6px;
    }
    .body-content {
      padding: 35px 30px;
    }
    h1 {
      font-size: 22px;
      color: #244E37;
      margin-top: 0;
      margin-bottom: 16px;
      font-weight: 700;
    }
    p {
      font-size: 15px;
      line-height: 1.6;
      color: #4B5563;
      margin-bottom: 18px;
    }
    .badge {
      display: inline-block;
      padding: 6px 14px;
      border-radius: 20px;
      font-size: 13px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }
    .badge-success {
      background-color: #DEF7EC;
      color: #03543F;
    }
    .badge-rejected {
      background-color: #FDE8E8;
      color: #9B1C1C;
    }
    .badge-info {
      background-color: #E1EFFE;
      color: #1E429F;
    }
    .highlight-box {
      background-color: #F6F4EF;
      border-left: 4px solid #C68132;
      padding: 16px;
      border-radius: 0 8px 8px 0;
      margin: 22px 0;
    }
    .btn {
      display: inline-block;
      background-color: #244E37;
      color: #FFFFFF !important;
      text-decoration: none;
      font-weight: 600;
      padding: 12px 28px;
      border-radius: 6px;
      margin-top: 10px;
      font-size: 15px;
    }
    .table-details {
      width: 100%;
      border-collapse: collapse;
      margin: 20px 0;
    }
    .table-details th, .table-details td {
      padding: 12px 14px;
      text-align: left;
      border-bottom: 1px solid #E5E7EB;
      font-size: 14px;
    }
    .table-details th {
      color: #6B7280;
      font-weight: 600;
      width: 40%;
    }
    .table-details td {
      color: #1F2937;
      font-weight: 500;
    }
    .footer {
      background-color: #F6F4EF;
      padding: 22px;
      text-align: center;
      border-top: 1px solid #E5E7EB;
    }
    .footer p {
      font-size: 12px;
      color: #9CA3AF;
      margin: 4px 0;
    }
  </style>
</head>
<body>
  <div class="wrapper">
    <div class="container">
      <div class="header">
        <div class="header-logo">OWNLY</div>
        <div class="header-tagline">Tokenized Real Estate Ecosystem</div>
      </div>
      <div class="body-content">
        ${contentHTML}
      </div>
      <div class="footer">
        <p>&copy; ${new Date().getFullYear()} OWNLY Platform. All rights reserved.</p>
        <p>This is an automated notification. Please do not reply to this email.</p>
      </div>
    </div>
  </div>
</body>
</html>
`;

// 1. Welcome Email
exports.welcomeTemplate = (user) => {
  const name = user.fname || "Valued User";
  const roleText = user.role === "BUILDER" ? "Builder Account" : "Investor Account";
  
  const content = `
    <h1>Welcome to OWNLY, ${name}!</h1>
    <p>We are thrilled to welcome you to the OWNLY ecosystem. Your ${roleText} has been successfully created.</p>
    <p>OWNLY empowers you to participate in fractional real estate investments and development projects with complete transparency and blockchain security.</p>
    
    <div class="highlight-box">
      <strong style="color: #244E37;">Next Steps to Get Started:</strong>
      <ul style="margin-top: 8px; margin-bottom: 0; padding-left: 20px; color: #4B5563;">
        ${user.role === "BUILDER" 
          ? `<li>Complete your Builder Verification details in your dashboard.</li>
             <li>Submit your development projects for admin review.</li>` 
          : `<li>Complete your Investor KYC verification.</li>
             <li>Connect your Web3 Wallet to explore investment opportunities.</li>`
        }
      </ul>
    </div>
    
    <p>If you have any questions, our support team is always here to assist you.</p>
  `;
  return baseLayout("Welcome to OWNLY", content);
};

// 2. OTP Verification Email
exports.otpTemplate = (user, otp) => {
  const name = user.fname || "User";
  const content = `
    <h1>Your Verification Code</h1>
    <p>Hello ${name},</p>
    <p>Use the following One-Time Password (OTP) to complete your verification request. This code is valid for 10 minutes.</p>
    
    <div style="text-align: center; margin: 30px 0;">
      <span style="font-size: 32px; font-weight: 800; letter-spacing: 6px; color: #244E37; background-color: #F6F4EF; padding: 14px 28px; border-radius: 8px; border: 2px dashed #C68132; display: inline-block;">
        ${otp}
      </span>
    </div>
    
    <p>If you did not request this code, please ignore this email or contact support if you suspect unauthorized access.</p>
  `;
  return baseLayout("Your Verification Code - OWNLY", content);
};

// 3. Password Reset Link / Code Email
exports.passwordResetTemplate = (user, resetTokenOrOTP) => {
  const name = user.fname || "User";
  const content = `
    <h1>Password Reset Request</h1>
    <p>Hello ${name},</p>
    <p>We received a request to reset the password for your OWNLY account.</p>
    
    <div style="text-align: center; margin: 25px 0;">
      <div style="font-size: 26px; font-weight: 700; letter-spacing: 4px; color: #244E37; background-color: #F6F4EF; padding: 12px 24px; border-radius: 6px; border: 1px solid #C68132; display: inline-block;">
        ${resetTokenOrOTP}
      </div>
    </div>
    
    <p>Enter this verification token in the password reset page to update your password. This code will expire shortly.</p>
    <p>If you did not request a password reset, no action is needed and your account remains safe.</p>
  `;
  return baseLayout("Password Reset Request - OWNLY", content);
};

// 4. Password Reset Confirmation Email
exports.passwordResetSuccessTemplate = (user) => {
  const name = user.fname || "User";
  const content = `
    <h1>Password Changed Successfully</h1>
    <p>Hello ${name},</p>
    <p>Your OWNLY account password was updated successfully.</p>
    <div class="highlight-box">
      <p style="margin: 0; color: #244E37;"><strong>Security Notice:</strong> If you did not make this change, please contact our security team immediately to secure your account.</p>
    </div>
  `;
  return baseLayout("Password Reset Confirmation - OWNLY", content);
};

// 5. KYC Approved Email
exports.kycApprovedTemplate = (user) => {
  const name = user.fname || "Investor";
  const content = `
    <h1>KYC Verification Approved! <span class="badge badge-success">Verified</span></h1>
    <p>Hello ${name},</p>
    <p>Great news! Your KYC identity verification has been reviewed and <strong style="color: #244E37;">APPROVED</strong> by the admin team.</p>
    
    <div class="highlight-box">
      <strong style="color: #244E37;">Your Investor Account is Fully Activated:</strong>
      <p style="margin-top: 6px; margin-bottom: 0;">You can now browse available property listings, connect your Web3 wallet, and start investing in tokenized real estate assets on OWNLY.</p>
    </div>
  `;
  return baseLayout("KYC Approved - OWNLY", content);
};

// 6. KYC Rejected Email
exports.kycRejectedTemplate = (user, reason) => {
  const name = user.fname || "Investor";
  const content = `
    <h1>KYC Verification Update <span class="badge badge-rejected">Action Required</span></h1>
    <p>Hello ${name},</p>
    <p>Thank you for submitting your identity documents. After administrative review, your KYC verification status is set to <strong style="color: #9B1C1C;">REJECTED</strong>.</p>
    
    ${reason ? `
    <div class="highlight-box" style="border-left-color: #9B1C1C;">
      <strong style="color: #9B1C1C;">Reason for Rejection:</strong>
      <p style="margin-top: 6px; margin-bottom: 0; color: #1F2937;">${reason}</p>
    </div>` : ""}

    <p><strong>Instructions to resubmit:</strong> Please log into your OWNLY dashboard, review your ID proof details and selfie image, and resubmit clear, valid documentation.</p>
  `;
  return baseLayout("KYC Verification Update - OWNLY", content);
};

// 7. Builder Approved Email
exports.builderApprovedTemplate = (user) => {
  const name = user.fname || "Builder";
  const company = user.company_name ? ` (${user.company_name})` : "";
  const content = `
    <h1>Builder Account Approved! <span class="badge badge-success">Verified</span></h1>
    <p>Hello ${name}${company},</p>
    <p>Congratulations! Your Builder Account registration and credentials have been verified and <strong style="color: #244E37;">APPROVED</strong> by the platform administrator.</p>
    
    <div class="highlight-box">
      <strong style="color: #244E37;">What you can do now:</strong>
      <ul style="margin-top: 8px; margin-bottom: 0; padding-left: 20px; color: #4B5563;">
        <li>Access your Builder Dashboard.</li>
        <li>Submit new development projects for fractional listing.</li>
        <li>Upload construction documentation and manage project milestones.</li>
      </ul>
    </div>
  `;
  return baseLayout("Builder Account Approved - OWNLY", content);
};

// 8. Builder Rejected Email
exports.builderRejectedTemplate = (user, reason) => {
  const name = user.fname || "Builder";
  const content = `
    <h1>Builder Account Status Update <span class="badge badge-rejected">Rejected</span></h1>
    <p>Hello ${name},</p>
    <p>Thank you for submitting your builder registration details to OWNLY. Unfortunately, your builder verification has been <strong style="color: #9B1C1C;">REJECTED</strong>.</p>
    
    ${reason ? `
    <div class="highlight-box" style="border-left-color: #9B1C1C;">
      <strong style="color: #9B1C1C;">Reason:</strong>
      <p style="margin-top: 6px; margin-bottom: 0; color: #1F2937;">${reason}</p>
    </div>` : ""}

    <p>Please update your license details or upload corrected company documents before resubmitting your application.</p>
  `;
  return baseLayout("Builder Verification Update - OWNLY", content);
};

// 9. Investment Confirmation Email
exports.investmentConfirmationTemplate = (user, details) => {
  const name = user.fname || "Investor";
  const {
    propertyTitle,
    investedAmount,
    tokensBought,
    tokenPrice,
    transactionHash,
    investmentDate
  } = details;

  const content = `
    <h1>Investment Confirmation <span class="badge badge-success">Successful</span></h1>
    <p>Hello ${name},</p>
    <p>Thank you for investing with OWNLY. Your investment transaction has been processed and confirmed on the blockchain.</p>
    
    <table class="table-details">
      <tr>
        <th>Property Title</th>
        <td>${propertyTitle || "Tokenized Property"}</td>
      </tr>
      <tr>
        <th>Investment Amount</th>
        <td>₹${Number(investedAmount).toLocaleString("en-IN")}</td>
      </tr>
      <tr>
        <th>Tokens Allocated</th>
        <td>${tokensBought} Token(s) @ ₹${tokenPrice} / token</td>
      </tr>
      ${transactionHash ? `
      <tr>
        <th>Transaction Hash</th>
        <td style="font-family: monospace; word-break: break-all; font-size: 12px; color: #244E37;">${transactionHash}</td>
      </tr>` : ""}
      <tr>
        <th>Investment Date</th>
        <td>${investmentDate ? new Date(investmentDate).toLocaleString() : new Date().toLocaleString()}</td>
      </tr>
    </table>

    <div class="highlight-box">
      <p style="margin: 0;">You can view your token holdings, yield earnings, and property details at any time in your investor portfolio dashboard.</p>
    </div>
  `;
  return baseLayout("Investment Confirmation - OWNLY", content);
};

// 10. Builder Project Approved Email
exports.projectApprovedTemplate = (user, project) => {
  const name = user.fname || "Builder";
  const content = `
    <h1>Project Listing Approved! <span class="badge badge-success">Approved</span></h1>
    <p>Hello ${name},</p>
    <p>Great news! Your project proposal <strong style="color: #244E37;">"${project.title}"</strong> has been approved by the OWNLY admin team and is now live on the marketplace.</p>
    
    <div class="highlight-box">
      <strong style="color: #244E37;">Project Summary:</strong>
      <table class="table-details">
        <tr><th>Project Title</th><td>${project.title}</td></tr>
        <tr><th>Location</th><td>${project.location}</td></tr>
        <tr><th>Funding Goal</th><td>₹${Number(project.total_funding_goal).toLocaleString("en-IN")}</td></tr>
        <tr><th>Token Price</th><td>₹${Number(project.token_price).toLocaleString("en-IN")}</td></tr>
        <tr><th>Tokens Allocated</th><td>${Number(project.total_tokens).toLocaleString()}</td></tr>
      </table>
    </div>
    <p>Investors can now discover and purchase tokens for your project. Manage construction milestones and publish site updates from your Builder Console.</p>
  `;
  return baseLayout(`Project Approved: ${project.title} - OWNLY`, content);
};

// 11. Builder Project Rejected Email
exports.projectRejectedTemplate = (user, project, reason) => {
  const name = user.fname || "Builder";
  const content = `
    <h1>Project Status Update <span class="badge badge-rejected">Rejected</span></h1>
    <p>Hello ${name},</p>
    <p>Your project submission <strong style="color: #9B1C1C;">"${project.title}"</strong> has been reviewed by the compliance team and set to <strong>REJECTED</strong>.</p>
    
    ${reason ? `
    <div class="highlight-box" style="border-left-color: #9B1C1C;">
      <strong style="color: #9B1C1C;">Reason for Rejection:</strong>
      <p style="margin-top: 6px; margin-bottom: 0; color: #1F2937;">${reason}</p>
    </div>` : ""}

    <p>Please review your project details, funding goals, or RERA document uploads in your Builder Console before resubmitting.</p>
  `;
  return baseLayout(`Project Proposal Update: ${project.title} - OWNLY`, content);
};

