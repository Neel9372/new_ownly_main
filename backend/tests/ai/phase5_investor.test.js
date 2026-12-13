/**
 * OWNLY AI — Phase 5 Investor & Portfolio Tools Test Suite
 *
 * Tests:
 *   - All 9 investor tools (profile, portfolio, tokens, transactions,
 *     rental income, investment history, summary, token transfer disclosure,
 *     exit window info)
 *   - Strict authentication & role isolation (VISITOR/BUILDER/ADMIN blocked)
 *   - Ownership isolation: LLM-supplied user_id/investor_id ignored; only
 *     context.userId is queried
 *   - No confidential fields (password, id_proof_number, id_proof_image,
 *     selfie_image) exposed
 *   - SQL injection safety on transaction filter
 */

const investorTools = require('../../ai/tools/investorTools');
const { getEnabledToolsForRole, getToolByName } = require('../../ai/tools/index');

function createMockInvestorDb() {
  const users = [
    {
      id: 101,
      fname: 'Aarav',
      lname: 'Shah',
      role: 'INVESTOR',
      password: '$2b$10$SECRET_HASH_DO_NOT_LEAK',
      kyc_status: 'VERIFIED',
      kyc_rejection_reason: null,
      id_proof_type: 'PAN',
      id_proof_number: 'ABCDE1234F',
      id_proof_image: 'data:image/png;base64,SECRET',
      selfie_image: 'data:image/png;base64,SECRET',
      wallet_status: 'CONNECTED',
      wallet_address: '0x1111111111111111111111111111111111111111',
      created_at: '2026-01-15',
    },
    {
      id: 202,
      fname: 'Other',
      lname: 'Investor',
      role: 'INVESTOR',
      password: '$2b$10$OTHER_HASH',
      kyc_status: 'SUBMITTED',
      wallet_status: 'NOT_CONNECTED',
      wallet_address: null,
      created_at: '2026-02-01',
    },
  ];

  const investments = [
    {
      id: 1,
      user_id: 101,
      property_id: 1,
      tokens_owned: 10,
      invested_amount: '37000',
      transaction_hash: '0xtx101',
      created_at: '2026-04-10',
      title: 'Skyline Towers, Bandra West',
      location: 'Bandra West, Mumbai',
      property_type: 'Residential',
      property_status: 'AVAILABLE',
      token_price: '3700',
      total_tokens: 5000,
      funding_percentage: '42',
      current_valuation: '18500000',
      gross_yield: '9.2',
      net_yield: '7.8',
      predicted_roi: '14.3',
    },
    {
      id: 2,
      user_id: 202,
      property_id: 2,
      tokens_owned: 50,
      invested_amount: '262500',
      transaction_hash: '0xtx202',
      created_at: '2026-04-11',
      title: 'Peninsula Business Park',
      location: 'Lower Parel, Mumbai',
      property_type: 'Commercial',
      property_status: 'AVAILABLE',
      token_price: '5250',
      total_tokens: 8000,
      funding_percentage: '67',
      current_valuation: '42000000',
      gross_yield: '11.0',
      net_yield: '9.5',
      predicted_roi: '15.5',
    },
  ];

  const transactions = [
    {
      id: 1,
      user_id: 101,
      property_id: 1,
      amount: '37000',
      type: 'INVEST',
      transaction_hash: '0xtx101',
      status: 'SUCCESS',
      created_at: '2026-04-10',
      property_title: 'Skyline Towers, Bandra West',
      location: 'Bandra West, Mumbai',
    },
    {
      id: 2,
      user_id: 101,
      property_id: 1,
      amount: '550',
      type: 'RENTAL',
      transaction_hash: null,
      status: 'SUCCESS',
      created_at: '2026-05-31',
      property_title: 'Skyline Towers, Bandra West',
      location: 'Bandra West, Mumbai',
      month: 'May',
      year: 2026,
    },
    {
      id: 3,
      user_id: 202,
      property_id: 2,
      amount: '262500',
      type: 'INVEST',
      transaction_hash: '0xtx202',
      status: 'SUCCESS',
      created_at: '2026-04-11',
      property_title: 'Peninsula Business Park',
      location: 'Lower Parel, Mumbai',
    },
  ];

  return {
    async query(sql, params = []) {
      const s = String(sql).replace(/\s+/g, ' ').trim();
      const userId = Number(params[0]);

      if (s.includes('FROM users WHERE id = $1')) {
        const u = users.find(x => x.id === userId);
        return { rows: u ? [u] : [] };
      }
      if (s.includes('FROM investments i')) {
        return { rows: investments.filter(i => i.user_id === userId) };
      }
      if (s.includes('COALESCE(SUM(amount), 0) AS total_rental')) {
        const total = transactions
          .filter(t => t.user_id === userId && t.type === 'RENTAL' && t.status === 'SUCCESS')
          .reduce((sum, t) => sum + Number(t.amount), 0);
        return { rows: [{ total_rental: String(total) }] };
      }
      if (s.includes("t.type = 'RENTAL'")) {
        return {
          rows: transactions
            .filter(t => t.user_id === userId && t.type === 'RENTAL')
            .map(t => ({ ...t, rental_received: t.amount })),
        };
      }
      if (s.includes("t.type = 'INVEST'")) {
        return { rows: transactions.filter(t => t.user_id === userId && t.type === 'INVEST') };
      }
      if (s.includes('t.transaction_hash IS NOT NULL')) {
        return { rows: transactions.filter(t => t.user_id === userId && t.transaction_hash) };
      }
      if (s.includes('FROM transactions t')) {
        let rows = transactions.filter(t => t.user_id === userId);
        if (s.includes('AND t.type = $2')) {
          rows = rows.filter(t => t.type === params[1]);
        }
        return { rows };
      }
      return { rows: [] };
    },
  };
}

describe('Phase 5 — Investor & Portfolio Tools', () => {
  const investorCtx = () => ({ userId: 101, role: 'INVESTOR', db: createMockInvestorDb() });

  it('exposes all 9 Phase 5 tools exclusively to INVESTOR role', () => {
    const invNames = getEnabledToolsForRole('INVESTOR').map(t => t.name);
    const visNames = getEnabledToolsForRole('VISITOR').map(t => t.name);
    const bldNames = getEnabledToolsForRole('BUILDER').map(t => t.name);

    const expected = [
      'getInvestorProfile',
      'getInvestorPortfolio',
      'getInvestorTokens',
      'getInvestorTransactions',
      'getRentalIncomeHistory',
      'getInvestmentHistory',
      'getInvestorInvestmentSummary',
      'getTokenTransferHistory',
      'getInvestorExitInformation',
    ];
    for (const name of expected) {
      expect(invNames).toContain(name);
      expect(visNames).not.toContain(name);
      expect(bldNames).not.toContain(name);
      expect(getToolByName(name, 'VISITOR')).toBeNull();
      expect(getToolByName(name, 'BUILDER')).toBeNull();
    }
  });

  it('rejects unauthenticated visitors and non-investor roles even if called directly', async () => {
    const db = createMockInvestorDb();
    for (const tool of Object.values(investorTools)) {
      const r1 = await tool.execute({}, { userId: null, role: 'VISITOR', db });
      expect(r1.ok).toBe(false);
      expect(r1.error).toMatch(/Authentication required/i);

      const r2 = await tool.execute({}, { userId: 101, role: 'BUILDER', db });
      expect(r2.ok).toBe(false);
      expect(r2.error).toMatch(/Access denied/i);
    }
  });

  it('1. getInvestorProfile returns safe fields and omits password/ID images/numbers', async () => {
    const res = await investorTools.getInvestorProfile.execute({ user_id: 202 }, investorCtx());
    expect(res.ok).toBe(true);
    expect(res.data.id).toBe(101); // ignored args.user_id = 202
    expect(res.data.kyc_status).toBe('VERIFIED');
    expect(res.data).not.toHaveProperty('password');
    expect(res.data).not.toHaveProperty('id_proof_number');
    expect(res.data).not.toHaveProperty('id_proof_image');
    expect(res.data).not.toHaveProperty('selfie_image');
  });

  it('2. getInvestorPortfolio & 3. getInvestorTokens compute ownership strictly for context.userId', async () => {
    const port = await investorTools.getInvestorPortfolio.execute({ investor_id: 202 }, investorCtx());
    expect(port.ok).toBe(true);
    expect(port.data.properties_count).toBe(1);
    expect(port.data.total_tokens_owned).toBe(10);
    expect(port.data.total_invested_inr).toBe(37000);
    expect(port.data.holdings[0].ownership_percentage).toBe(0.2);

    const tokens = await investorTools.getInvestorTokens.execute({}, investorCtx());
    expect(tokens.ok).toBe(true);
    expect(tokens.data.total_tokens_owned).toBe(10);
  });

  it('4. getInvestorTransactions filters cleanly and rejects invalid type', async () => {
    const r = await investorTools.getInvestorTransactions.execute({ type: 'RENTAL' }, investorCtx());
    expect(r.ok).toBe(true);
    expect(r.data.count).toBe(1);
    expect(r.data.transactions[0].amount).toBe(550);

    const bad = await investorTools.getInvestorTransactions.execute({ type: 'DROP_TABLE' }, investorCtx());
    expect(bad.ok).toBe(false);
  });

  it('5. getRentalIncomeHistory, 6. getInvestmentHistory & 7. getInvestorInvestmentSummary return accurate totals', async () => {
    const rent = await investorTools.getRentalIncomeHistory.execute({}, investorCtx());
    expect(rent.data.total_rental_received_inr).toBe(550);

    const inv = await investorTools.getInvestmentHistory.execute({}, investorCtx());
    expect(inv.data.count).toBe(1);
    expect(inv.data.investments[0].amount_invested).toBe(37000);

    const sum = await investorTools.getInvestorInvestmentSummary.execute({}, investorCtx());
    expect(sum.data.total_invested_inr).toBe(37000);
    expect(sum.data.actual_rental_income_received_inr).toBe(550);
  });

  it('8. getTokenTransferHistory & 9. getInvestorExitInformation clearly disclose DB limitations', async () => {
    const xfer = await investorTools.getTokenTransferHistory.execute({}, investorCtx());
    expect(xfer.ok).toBe(true);
    expect(xfer.data.peer_wallet_transfer_tracking_supported).toBe(false);
    expect(xfer.data.note).toMatch(/no database table/i);

    const exit = await investorTools.getInvestorExitInformation.execute({}, investorCtx());
    expect(exit.ok).toBe(true);
    expect(exit.data.live_exit_window_db_available).toBe(false);
    expect(exit.data.documented_policy.biannual_months).toEqual(['April', 'October']);
  });
});
