# OWNLY Platform Functionalities Guide

Approved knowledge document describing the implemented platform workflows, user roles, and features across OWNLY.

## User Roles and Authentication

OWNLY supports three authenticated account roles plus public visitors:
- **Visitor (Unauthenticated):** Can browse public property listings and ask the OWNLY Assistant general questions about how the platform works.
- **Investor:** Can complete KYC, connect a MetaMask wallet, invest in listed properties, track token holdings and ownership percentage, view transaction history, and monitor rental income distributions.
- **Builder (Property Developer):** Can submit company and RERA/MCA verification details, submit pre-construction projects for admin review, upload project documents, define construction milestones, post project updates, and track funding progress.
- **Admin:** Can review and approve/reject user KYC submissions, builder verifications, and builder projects, add new properties (including RERA property lookup), mark construction milestones complete, distribute rental income to property investors, and manage platform users.

Account authentication supports email/password signup and login, JWT session authentication, and OTP-based forgot-password / reset-password recovery via email.

## KYC Verification Workflow

Before investing, users submit KYC verification from the KYC page:
1. Select an ID proof type and enter the ID proof number.
2. Upload an ID proof image and a selfie image.
3. Track KYC status (`NOT_SUBMITTED`, `SUBMITTED`, `VERIFIED`, or `REJECTED`, including any rejection reason if rejected).
4. Platform administrators review pending KYC submissions and approve or reject them.

## Wallet Connection and On-Chain Investing

OWNLY uses wallet-native custody with MetaMask on the Polygon Amoy network (Chain ID 80002):
- Users connect their wallet address to their OWNLY profile (`PATCH /auth/wallet`).
- Investments use on-chain smart contracts (`OwnlyProperty`, `MockINRC`, `OwnlyTreasury`, `OwnlyPool`, `OwnlyValuation`, `OwnlyExitWindow`) and record the transaction hash (`POST /investments/invest`) along with the property ID and number of tokens purchased.
- When viewing a property, investors see property financials (property price, transaction costs, total investment cost, gross/net yield, annual appreciation, predicted ROI), funding metrics (total tokens, token price, funded amount, funding percentage, investor count, closing date, current valuation, tokens sold/remaining), and leasing details (leasing strategy, occupancy rate, projected annual rent, payment schedule, property manager and fee).

## Portfolio, Transactions, and Rental Income

Authenticated investors can access:
- **Portfolio Summary:** Total invested amount, total tokens owned, and total properties held, plus per-property ownership percentage and estimated annual return.
- **Transaction History:** Records of `INVEST`, `RENTAL`, and `WITHDRAW` transactions with status (`PENDING`, `SUCCESS`, `FAILED`) and transaction hash.
- **Rental Income:** Rental distributions are triggered by platform admins per property, month, and year and distributed proportionally based on token holdings. Investors can view their personal rental income history as well as property-level rental distribution history.

## Builder Portal and Pre-Construction Funding

Builders use the Builder Portal to raise pre-construction funding:
1. **Builder Verification:** Submit company and compliance documents (GST certificate, incorporation certificate, company PAN, RERA certificate, director ID, CIN number, and RERA registration number) for MCA/RERA checks and admin approval.
2. **Project Submission:** Submit a project with property type, location, description, total funding goal, funding deadline, construction start, expected completion, total tokens, and token price.
3. **Documents and Milestones:** Upload supporting project documents and define staged construction milestones with target funding percentages and due dates.
4. **Progress Updates and Milestone Completion:** Post project updates (title, description, photos) for investors. Admins review pending projects (`APPROVED` / `REJECTED`) and mark completed milestones so escrow-gated progress is tracked transparently.

## OWNLY AI Assistant Capabilities and Limits

The OWNLY AI Assistant is available across all pages via the floating chat widget:
- **What it can do:** Answer questions about OWNLY's fractional real estate models (Rental SPV and Builder Raise), KYC, wallet setup, portfolio/builder/admin workflows, and exit windows using approved OWNLY knowledge documents.
- **Role awareness:** Responses and session persistence adapt to your role (`VISITOR`, `INVESTOR`, `BUILDER`, `ADMIN`). Authenticated users have conversation sessions persisted on the server; visitors keep conversation history in browser memory.
- **What it cannot do:** It is strictly read-only and informational. It does not give financial advice, guarantee returns, purchase tokens, transfer funds, connect wallets, or approve/reject KYC, builders, projects, or milestones.
