/**
 * OWNLY AI — Phase 7 Financial & Investment Calculators Test Suite
 *
 * Tests:
 *   A. Token allocation calculator (whole tokens, remainder, ownership %, zero amount, div-by-zero)
 *   B. NAV calculator (explicit inputs, liabilities, DB lookup, zero tokens rejected)
 *   C. Rental income calculator (pro-rata allocation, deductions, actual vs projected)
 *   D. Return calculator (compound appreciation + rental, zero investment, disclaimer)
 *   E. Exit calculation (gross, unconfigured fees/taxes default 0, explicit fees/taxes)
 *   F. Currency formatting (INR) & AI tool wrapper integration
 */

const {
  RETURN_DISCLAIMER,
  formatINR,
  calculateTokenAllocationPure,
  calculateNAVPure,
  calculateRentalIncomePure,
  calculateEstimatedReturnPure,
  calculateExitProceedsPure,
} = require('../../ai/calculators/index');
const calculatorTools = require('../../ai/tools/calculatorTools');

describe('Phase 7 — Pure Financial Calculators', () => {
  it('A. Token allocation uses whole-token floor rule and guards zero token price', () => {
    const r = calculateTokenAllocationPure({
      totalTokens: 5000,
      tokenPrice: 3700,
      investAmount: 10000,
    });
    expect(r.tokens).toBe(2);
    expect(r.actual_investment_amount).toBe(7400);
    expect(r.remaining_investment_amount).toBe(2600);
    expect(r.ownership_percentage).toBe(0.04);

    const zeroInv = calculateTokenAllocationPure({
      totalTokens: 5000,
      tokenPrice: 3700,
      investAmount: 0,
    });
    expect(zeroInv.tokens).toBe(0);
    expect(zeroInv.ownership_percentage).toBe(0);

    expect(() =>
      calculateTokenAllocationPure({ totalTokens: 5000, tokenPrice: 0, investAmount: 10000 })
    ).toThrow(/greater than 0/);
    expect(() =>
      calculateTokenAllocationPure({ totalTokens: 0, tokenPrice: 3700, investAmount: 10000 })
    ).toThrow(/greater than 0/);
  });

  it('B. NAV calculator handles liabilities, precision, and zero total tokens', () => {
    const nav = calculateNAVPure({
      currentValuation: 18500000,
      totalTokens: 5000,
      liabilities: 500000,
    });
    expect(nav.net_asset_value).toBe(18000000);
    expect(nav.nav_per_token).toBe(3600);

    expect(() =>
      calculateNAVPure({ currentValuation: 1000000, totalTokens: 0 })
    ).toThrow(/greater than 0/);
  });

  it('C. Rental income calculator computes pro-rata allocation and deductions', () => {
    const rent = calculateRentalIncomePure({
      actualRentalIncome: 500000,
      tokensOwned: 100,
      totalTokens: 5000,
      deductions: 500,
    });
    expect(rent.ownership_percentage).toBe(2);
    expect(rent.gross_rental_allocation).toBe(10000);
    expect(rent.net_investor_distribution).toBe(9500);
    expect(rent.income_basis).toBe('actual');

    expect(() =>
      calculateRentalIncomePure({ actualRentalIncome: 1000, tokensOwned: 6000, totalTokens: 5000 })
    ).toThrow(/cannot exceed/);
  });

  it('D. Return calculator returns illustrative totals + exact disclaimer', () => {
    const ret = calculateEstimatedReturnPure({
      initialInvestment: 100000,
      annualRentalYieldPct: 8,
      annualAppreciationPct: 5,
      holdingYears: 2,
    });
    expect(ret.assumed_rental_income).toBe(16000);
    expect(ret.assumed_appreciation).toBe(10250);
    expect(ret.estimated_total_return).toBe(26250);
    expect(ret.estimated_return_percentage).toBe(26.25);
    expect(ret.disclaimer).toBe(RETURN_DISCLAIMER);
  });

  it('E. Exit calculator defaults unconfigured fees/taxes to 0 and computes net proceeds', () => {
    const ex = calculateExitProceedsPure({
      tokensToSell: 10,
      salePricePerToken: 4000,
    });
    expect(ex.gross_sale_value).toBe(40000);
    expect(ex.platform_fees).toBe(0);
    expect(ex.applicable_taxes).toBe(0);
    expect(ex.estimated_net_proceeds).toBe(40000);
    expect(ex.fees_configured_in_platform).toBe(false);

    const exWithFees = calculateExitProceedsPure({
      tokensToSell: 10,
      salePricePerToken: 4000,
      platformFeePct: 2,
      taxAmount: 500,
    });
    expect(exWithFees.platform_fees).toBe(800);
    expect(exWithFees.estimated_net_proceeds).toBe(38700);
  });

  it('F. Currency formatter formats INR cleanly', () => {
    expect(formatINR(18500000)).toBe('₹1,85,00,000.00');
    expect(formatINR(0)).toBe('₹0.00');
  });
});

describe('Phase 7 — Calculator AI Tool Wrappers', () => {
  const fakeDb = {
    async query() {
      return {
        rows: [
          {
            id: 1,
            title: 'Skyline Towers',
            total_tokens: 5000,
            token_price: '3700',
            total_tokens_remaining: '2900',
            current_valuation: '18500000',
            total_rent_distributed: '400000',
            net_yield: '7.8',
          },
        ],
      };
    },
  };

  it('executes DB-backed token allocation, NAV, rental, and investor ownership metrics', async () => {
    const alloc = await calculatorTools.calculateTokenAllocation.execute(
      { property_id: 1, invest_amount: 15000 },
      { userId: null, role: 'VISITOR', db: fakeDb }
    );
    expect(alloc.ok).toBe(true);
    expect(alloc.data.tokens).toBe(4);
    expect(alloc.data.remaining_investment_amount).toBe(200);

    const nav = await calculatorTools.calculateNAV.execute(
      { property_id: 1 },
      { userId: null, role: 'VISITOR', db: fakeDb }
    );
    expect(nav.ok).toBe(true);
    expect(nav.data.nav_per_token).toBe(3700);

    const rent = await calculatorTools.calculateRentalIncome.execute(
      { property_id: 1, tokens_owned: 50 },
      { userId: null, role: 'VISITOR', db: fakeDb }
    );
    expect(rent.ok).toBe(true);
    expect(rent.data.gross_rental_allocation).toBe(4000);

    const own = await calculatorTools.calculateOwnershipMetrics.execute(
      { property_id: 1, tokens_owned: 100 },
      { userId: 7, role: 'INVESTOR', db: fakeDb }
    );
    expect(own.ok).toBe(true);
    expect(own.data.ownership_percentage).toBe(2);
  });

  it('rejects negative/invalid calculator arguments cleanly', async () => {
    const badRet = await calculatorTools.calculateEstimatedReturn.execute(
      { initial_investment: -100 },
      {}
    );
    expect(badRet.ok).toBe(false);

    const badExit = await calculatorTools.calculateExitProceeds.execute(
      { tokens_to_sell: -5, sale_price_per_token: 100 },
      {}
    );
    expect(badExit.ok).toBe(false);
  });
});
