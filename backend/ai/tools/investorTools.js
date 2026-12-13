/**
 * OWNLY AI — Phase 5: Investor & Portfolio Tools (READ-ONLY, AUTHENTICATED)
 *
 * Implements the 9 investor tools:
 *   1. getInvestorProfile
 *   2. getInvestorPortfolio
 *   3. getInvestorTokens
 *   4. getInvestorTransactions
 *   5. getRentalIncomeHistory
 *   6. getInvestmentHistory
 *   7. getInvestorInvestmentSummary
 *   8. getTokenTransferHistory
 *   9. getInvestorExitInformation
 *
 * Security invariants:
 *   - Always derives userId from server-side context.userId (never LLM args).
 *   - Rejects unauthenticated visitors and non-INVESTOR roles.
 *   - Never queries or returns password, id_proof_number, id_proof_image,
 *     selfie_image, private keys, or seed phrases.
 *   - Emits non-confidential audit log on every sensitive query.
 */

const { z } = require('zod');
const {
  requireDb,
  requireAuthenticatedUser,
  toNum,
  roundTo,
  formatDateIso,
  formatZodIssues,
} = require('./shared');

const txFilterSchema = z.object({
  type: z.enum(['INVEST', 'RENTAL', 'WITHDRAW']).optional(),
  limit: z.coerce.number().int().min(1).max(50).optional(),
});

function guardInvestor(context, toolName) {
  const dbErr = requireDb(context);
  if (dbErr) return { errorResponse: dbErr };

  const auth = requireAuthenticatedUser(context, ['INVESTOR']);
  if (auth.error) {
    return { errorResponse: { ok: false, error: auth.error } };
  }

  // Non-confidential audit trail (never logs PII, tokens, or payloads)
  console.info(`[AI Audit] tool=${toolName} userId=${auth.userId} role=${auth.role}`);
  return { userId: auth.userId, role: auth.role };
}

async function fetchHoldings(db, userId) {
  const res = await db.query(
    `SELECT i.id, i.property_id, i.tokens_owned, i.invested_amount,
            i.transaction_hash, i.created_at,
            p.title, p.location, p.property_type, p.status AS property_status,
            pf.token_price, pf.total_tokens, pf.funding_percentage, pf.current_valuation,
            pfi.gross_yield, pfi.net_yield, pfi.predicted_roi
     FROM investments i
     JOIN properties p ON i.property_id = p.id
     LEFT JOIN property_funding pf ON p.id = pf.property_id
     LEFT JOIN property_financials pfi ON p.id = pfi.property_id
     WHERE i.user_id = $1
     ORDER BY i.created_at DESC`,
    [userId]
  );

  return (res.rows || []).map(r => {
    const tokensOwned = toNum(r.tokens_owned) || 0;
    const totalTokens = toNum(r.total_tokens);
    const tokenPrice = toNum(r.token_price);
    const currentVal = toNum(r.current_valuation);
    const netYield = toNum(r.net_yield);
    const navPerToken = totalTokens && currentVal !== null ? currentVal / totalTokens : tokenPrice;
    const ownershipPct = totalTokens ? roundTo((tokensOwned / totalTokens) * 100, 4) : null;
    const estimatedValue = navPerToken !== null ? roundTo(tokensOwned * navPerToken, 2) : null;
    const estimatedAnnualReturn =
      netYield !== null && tokenPrice !== null
        ? roundTo((tokensOwned * netYield * tokenPrice) / 100, 2)
        : null;

    return {
      investment_id: r.id,
      property_id: r.property_id,
      title: r.title,
      location: r.location,
      property_type: r.property_type,
      property_status: r.property_status,
      tokens_owned: tokensOwned,
      total_tokens: totalTokens,
      ownership_percentage: ownershipPct,
      invested_amount: toNum(r.invested_amount),
      token_price: tokenPrice,
      nav_per_token: navPerToken !== null ? roundTo(navPerToken, 2) : null,
      estimated_current_value: estimatedValue,
      projected_net_yield_pct: netYield,
      estimated_annual_return: estimatedAnnualReturn,
      transaction_hash: r.transaction_hash || null,
      invested_at: formatDateIso(r.created_at),
    };
  });
}

// ── 1. getInvestorProfile ─────────────────────────────────────────────────────
const getInvestorProfile = {
  name: 'getInvestorProfile',
  description: 'Get the authenticated investor\'s non-sensitive profile, KYC status, and wallet connection status.',
  allowedRoles: ['INVESTOR'],
  enabled: true,
  declaration: {
    name: 'getInvestorProfile',
    description: 'Retrieve the logged-in investor\'s profile status (name, role, KYC status, wallet connection status, wallet address). Does not return passwords or identity document images/numbers.',
    parameters: { type: 'object', properties: {}, required: [] },
  },
  async execute(_args, context) {
    const g = guardInvestor(context, 'getInvestorProfile');
    if (g.errorResponse) return g.errorResponse;

    const res = await context.db.query(
      `SELECT id, fname, lname, role, kyc_status, kyc_rejection_reason,
              id_proof_type, wallet_status, wallet_address, created_at
       FROM users
       WHERE id = $1`,
      [g.userId]
    );
    const u = res.rows[0];
    if (!u) return { ok: false, error: 'Authenticated investor profile not found.' };

    return {
      ok: true,
      data: {
        id: u.id,
        name: `${u.fname || ''} ${u.lname || ''}`.trim(),
        role: u.role,
        kyc_status: u.kyc_status,
        id_proof_type: u.id_proof_type || null,
        kyc_rejection_reason: u.kyc_rejection_reason || null,
        wallet_status: u.wallet_status,
        wallet_address: u.wallet_address || null,
        ready_to_invest: u.kyc_status === 'VERIFIED' && u.wallet_status === 'CONNECTED',
        member_since: formatDateIso(u.created_at),
      },
    };
  },
};

// ── 2. getInvestorPortfolio ───────────────────────────────────────────────────
const getInvestorPortfolio = {
  name: 'getInvestorPortfolio',
  description: 'Get the authenticated investor\'s holdings across all properties.',
  allowedRoles: ['INVESTOR'],
  enabled: true,
  declaration: {
    name: 'getInvestorPortfolio',
    description: 'Retrieve the logged-in investor\'s full property portfolio: invested properties, tokens owned, ownership percentage, invested amount, estimated current value, and projected annual return.',
    parameters: { type: 'object', properties: {}, required: [] },
  },
  async execute(_args, context) {
    const g = guardInvestor(context, 'getInvestorPortfolio');
    if (g.errorResponse) return g.errorResponse;

    const holdings = await fetchHoldings(context.db, g.userId);
    const totalInvested = roundTo(holdings.reduce((s, h) => s + (h.invested_amount || 0), 0), 2);
    const totalEstimatedValue = roundTo(
      holdings.reduce((s, h) => s + (h.estimated_current_value || 0), 0),
      2
    );
    const totalTokens = holdings.reduce((s, h) => s + h.tokens_owned, 0);

    return {
      ok: true,
      data: {
        properties_count: holdings.length,
        total_tokens_owned: totalTokens,
        total_invested_inr: totalInvested,
        estimated_portfolio_value_inr: totalEstimatedValue,
        holdings,
        message: holdings.length === 0 ? 'You do not currently hold any property investments.' : undefined,
        note: 'estimated_portfolio_value_inr uses current_valuation / total_tokens (or token_price) and is illustrative only.',
      },
    };
  },
};

// ── 3. getInvestorTokens ──────────────────────────────────────────────────────
const getInvestorTokens = {
  name: 'getInvestorTokens',
  description: 'Get token counts and ownership percentages per property for the authenticated investor.',
  allowedRoles: ['INVESTOR'],
  enabled: true,
  declaration: {
    name: 'getInvestorTokens',
    description: 'Retrieve how many tokens the logged-in investor owns in total and per property, including ownership percentage.',
    parameters: { type: 'object', properties: {}, required: [] },
  },
  async execute(_args, context) {
    const g = guardInvestor(context, 'getInvestorTokens');
    if (g.errorResponse) return g.errorResponse;

    const holdings = await fetchHoldings(context.db, g.userId);
    const totalTokens = holdings.reduce((s, h) => s + h.tokens_owned, 0);

    return {
      ok: true,
      data: {
        total_tokens_owned: totalTokens,
        positions: holdings.map(h => ({
          property_id: h.property_id,
          title: h.title,
          tokens_owned: h.tokens_owned,
          total_property_tokens: h.total_tokens,
          ownership_percentage: h.ownership_percentage,
          token_price: h.token_price,
        })),
        message: holdings.length === 0 ? 'You currently own 0 tokens.' : undefined,
      },
    };
  },
};

// ── 4. getInvestorTransactions ────────────────────────────────────────────────
const getInvestorTransactions = {
  name: 'getInvestorTransactions',
  description: 'Get recent transactions (INVEST, RENTAL, WITHDRAW) for the authenticated investor.',
  allowedRoles: ['INVESTOR'],
  enabled: true,
  declaration: {
    name: 'getInvestorTransactions',
    description: 'Retrieve transaction history for the logged-in investor. Optionally filter by transaction type (INVEST, RENTAL, WITHDRAW) and limit (1-50).',
    parameters: {
      type: 'object',
      properties: {
        type: { type: 'string', enum: ['INVEST', 'RENTAL', 'WITHDRAW'], description: 'Optional transaction type filter.' },
        limit: { type: 'integer', description: 'Maximum rows (1-50, default 20).' },
      },
      required: [],
    },
  },
  async execute(args, context) {
    const g = guardInvestor(context, 'getInvestorTransactions');
    if (g.errorResponse) return g.errorResponse;

    const parsed = txFilterSchema.safeParse(args || {});
    if (!parsed.success) {
      return { ok: false, error: `Invalid arguments — ${formatZodIssues(parsed.error)}` };
    }
    const { type, limit = 20 } = parsed.data;

    const params = [g.userId];
    let typeClause = '';
    if (type) {
      params.push(type);
      typeClause = `AND t.type = $${params.length}`;
    }
    params.push(limit);

    const res = await context.db.query(
      `SELECT t.id, t.property_id, t.amount, t.type, t.transaction_hash, t.status, t.created_at,
              p.title AS property_title, p.location
       FROM transactions t
       LEFT JOIN properties p ON t.property_id = p.id
       WHERE t.user_id = $1 ${typeClause}
       ORDER BY t.created_at DESC
       LIMIT $${params.length}`,
      params
    );

    const transactions = (res.rows || []).map(t => ({
      id: t.id,
      property_id: t.property_id,
      property_title: t.property_title || null,
      location: t.location || null,
      type: t.type,
      amount: toNum(t.amount),
      status: t.status,
      transaction_hash: t.transaction_hash || null,
      created_at: formatDateIso(t.created_at),
    }));

    return {
      ok: true,
      data: {
        count: transactions.length,
        transactions,
        message: transactions.length === 0 ? 'No transactions found for your account.' : undefined,
      },
    };
  },
};

// ── 5. getRentalIncomeHistory ─────────────────────────────────────────────────
const getRentalIncomeHistory = {
  name: 'getRentalIncomeHistory',
  description: 'Get actual rental income distributions received by the authenticated investor.',
  allowedRoles: ['INVESTOR'],
  enabled: true,
  declaration: {
    name: 'getRentalIncomeHistory',
    description: 'Retrieve actual rental income payouts received by the logged-in investor, with property breakdown and total amount received.',
    parameters: { type: 'object', properties: {}, required: [] },
  },
  async execute(_args, context) {
    const g = guardInvestor(context, 'getRentalIncomeHistory');
    if (g.errorResponse) return g.errorResponse;

    const res = await context.db.query(
      `SELECT t.id, t.property_id, t.amount AS rental_received, t.status, t.created_at,
              p.title AS property_title, p.location,
              rd.month, rd.year
       FROM transactions t
       JOIN properties p ON t.property_id = p.id
       LEFT JOIN rental_distributions rd
         ON rd.property_id = t.property_id
        AND DATE_TRUNC('day', rd.distributed_at) = DATE_TRUNC('day', t.created_at)
       WHERE t.user_id = $1 AND t.type = 'RENTAL'
       ORDER BY t.created_at DESC`,
      [g.userId]
    );

    const distributions = (res.rows || []).map(r => ({
      transaction_id: r.id,
      property_id: r.property_id,
      property_title: r.property_title,
      location: r.location,
      rental_received: toNum(r.rental_received),
      month: r.month || null,
      year: toNum(r.year),
      status: r.status,
      received_at: formatDateIso(r.created_at),
    }));

    const totalReceived = roundTo(
      distributions.reduce((s, r) => s + (r.rental_received || 0), 0),
      2
    );

    return {
      ok: true,
      data: {
        total_rental_received_inr: totalReceived,
        payout_count: distributions.length,
        distributions,
        message: distributions.length === 0 ? 'No rental income payouts have been recorded for your account yet.' : undefined,
      },
    };
  },
};

// ── 6. getInvestmentHistory ───────────────────────────────────────────────────
const getInvestmentHistory = {
  name: 'getInvestmentHistory',
  description: 'Get chronological investment purchases for the authenticated investor.',
  allowedRoles: ['INVESTOR'],
  enabled: true,
  declaration: {
    name: 'getInvestmentHistory',
    description: 'Retrieve the logged-in investor\'s investment purchase history (properties, amounts, transaction hashes, status, dates).',
    parameters: { type: 'object', properties: {}, required: [] },
  },
  async execute(_args, context) {
    const g = guardInvestor(context, 'getInvestmentHistory');
    if (g.errorResponse) return g.errorResponse;

    const res = await context.db.query(
      `SELECT t.id, t.property_id, t.amount, t.transaction_hash, t.status, t.created_at,
              p.title AS property_title, p.location, p.status AS property_status
       FROM transactions t
       LEFT JOIN properties p ON t.property_id = p.id
       WHERE t.user_id = $1 AND t.type = 'INVEST'
       ORDER BY t.created_at DESC`,
      [g.userId]
    );

    const purchases = (res.rows || []).map(r => ({
      transaction_id: r.id,
      property_id: r.property_id,
      property_title: r.property_title || null,
      location: r.location || null,
      property_status: r.property_status || null,
      amount_invested: toNum(r.amount),
      status: r.status,
      transaction_hash: r.transaction_hash || null,
      date: formatDateIso(r.created_at),
    }));

    return {
      ok: true,
      data: {
        count: purchases.length,
        investments: purchases,
        message: purchases.length === 0 ? 'No investment purchases recorded yet.' : undefined,
      },
    };
  },
};

// ── 7. getInvestorInvestmentSummary ───────────────────────────────────────────
const getInvestorInvestmentSummary = {
  name: 'getInvestorInvestmentSummary',
  description: 'Get high-level summary of investments, tokens, estimated portfolio value, and actual rental received.',
  allowedRoles: ['INVESTOR'],
  enabled: true,
  declaration: {
    name: 'getInvestorInvestmentSummary',
    description: 'Retrieve an overall investment summary for the logged-in investor: total invested, total tokens, properties count, estimated portfolio value, actual rental received, and KYC/wallet readiness.',
    parameters: { type: 'object', properties: {}, required: [] },
  },
  async execute(_args, context) {
    const g = guardInvestor(context, 'getInvestorInvestmentSummary');
    if (g.errorResponse) return g.errorResponse;

    const holdings = await fetchHoldings(context.db, g.userId);
    const rentalRes = await context.db.query(
      `SELECT COALESCE(SUM(amount), 0) AS total_rental
       FROM transactions
       WHERE user_id = $1 AND type = 'RENTAL' AND status = 'SUCCESS'`,
      [g.userId]
    );
    const userRes = await context.db.query(
      `SELECT kyc_status, wallet_status FROM users WHERE id = $1`,
      [g.userId]
    );

    const totalInvested = roundTo(holdings.reduce((s, h) => s + (h.invested_amount || 0), 0), 2);
    const totalEstimatedVal = roundTo(
      holdings.reduce((s, h) => s + (h.estimated_current_value || 0), 0),
      2
    );
    const totalTokens = holdings.reduce((s, h) => s + h.tokens_owned, 0);
    const totalRental = toNum(rentalRes.rows[0]?.total_rental) || 0;
    const u = userRes.rows[0] || {};

    return {
      ok: true,
      data: {
        total_properties: holdings.length,
        total_tokens_owned: totalTokens,
        total_invested_inr: totalInvested,
        estimated_portfolio_value_inr: totalEstimatedVal,
        actual_rental_income_received_inr: totalRental,
        kyc_status: u.kyc_status || null,
        wallet_status: u.wallet_status || null,
        holdings_status: holdings.map(h => ({
          property_id: h.property_id,
          title: h.title,
          property_status: h.property_status,
          tokens_owned: h.tokens_owned,
          invested_amount: h.invested_amount,
        })),
      },
    };
  },
};

// ── 8. getTokenTransferHistory ────────────────────────────────────────────────
const getTokenTransferHistory = {
  name: 'getTokenTransferHistory',
  description: 'Check token transfer history and explain database tracking limitations.',
  allowedRoles: ['INVESTOR'],
  enabled: true,
  declaration: {
    name: 'getTokenTransferHistory',
    description: 'Check token transfer history for the logged-in investor. Reports recorded on-platform transactions and clearly discloses if wallet-to-wallet peer transfers are not indexed in PostgreSQL.',
    parameters: { type: 'object', properties: {}, required: [] },
  },
  async execute(_args, context) {
    const g = guardInvestor(context, 'getTokenTransferHistory');
    if (g.errorResponse) return g.errorResponse;

    const txRes = await context.db.query(
      `SELECT t.id, t.property_id, t.amount, t.type, t.transaction_hash, t.status, t.created_at,
              p.title AS property_title
       FROM transactions t
       LEFT JOIN properties p ON t.property_id = p.id
       WHERE t.user_id = $1 AND t.transaction_hash IS NOT NULL
       ORDER BY t.created_at DESC
       LIMIT 20`,
      [g.userId]
    );

    return {
      ok: true,
      data: {
        peer_wallet_transfer_tracking_supported: false,
        on_platform_hash_transactions: (txRes.rows || []).map(r => ({
          id: r.id,
          property_id: r.property_id,
          property_title: r.property_title || null,
          type: r.type,
          amount: toNum(r.amount),
          transaction_hash: r.transaction_hash,
          status: r.status,
          created_at: formatDateIso(r.created_at),
        })),
        note: 'OWNLY PostgreSQL records INVEST, RENTAL, and WITHDRAW transactions only. There is no database table tracking peer-to-peer wallet-to-wallet token transfers; verify external wallet transfers directly on a Polygon Amoy block explorer.',
      },
    };
  },
};

// ── 9. getInvestorExitInformation ─────────────────────────────────────────────
const getInvestorExitInformation = {
  name: 'getInvestorExitInformation',
  description: 'Get the authenticated investor\'s holdings context and OWNLY exit window rules.',
  allowedRoles: ['INVESTOR'],
  enabled: true,
  declaration: {
    name: 'getInvestorExitInformation',
    description: 'Retrieve exit-eligibility context for the logged-in investor based on their holdings, plus documented biannual exit window policy (April & October). Discloses if live exit-window schedules are not stored in PostgreSQL.',
    parameters: { type: 'object', properties: {}, required: [] },
  },
  async execute(_args, context) {
    const g = guardInvestor(context, 'getInvestorExitInformation');
    if (g.errorResponse) return g.errorResponse;

    const holdings = await fetchHoldings(context.db, g.userId);
    const now = new Date();
    const month = now.getMonth() + 1; // 1-12
    const year = now.getFullYear();

    let nextWindowEstimate;
    if (month < 4) nextWindowEstimate = `April ${year}`;
    else if (month === 4) nextWindowEstimate = `April ${year} (currently in April window month)`;
    else if (month < 10) nextWindowEstimate = `October ${year}`;
    else if (month === 10) nextWindowEstimate = `October ${year} (currently in October window month)`;
    else nextWindowEstimate = `April ${year + 1}`;

    return {
      ok: true,
      data: {
        total_positions: holdings.length,
        total_tokens_owned: holdings.reduce((s, h) => s + h.tokens_owned, 0),
        holdings: holdings.map(h => ({
          property_id: h.property_id,
          title: h.title,
          property_status: h.property_status,
          tokens_owned: h.tokens_owned,
        })),
        documented_policy: {
          biannual_months: ['April', 'October'],
          estimated_next_scheduled_month: nextWindowEstimate,
          minimum_lock_in: 'None documented for holding tokens.',
          between_windows: 'Wallet-to-wallet transfers are permitted according to platform policy.',
        },
        live_exit_window_db_available: false,
        note: 'OWNLY does not currently store live exit-window open/close dates or bid-ask exit orders in PostgreSQL (only documented biannual policy in April and October exists). Confirm active exit-window status in the platform console.',
      },
    };
  },
};

module.exports = {
  getInvestorProfile,
  getInvestorPortfolio,
  getInvestorTokens,
  getInvestorTransactions,
  getRentalIncomeHistory,
  getInvestmentHistory,
  getInvestorInvestmentSummary,
  getTokenTransferHistory,
  getInvestorExitInformation,
};
