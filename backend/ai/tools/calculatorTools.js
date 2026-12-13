/**
 * OWNLY AI — Phase 7: Calculator Tool Wrappers
 *
 * Exposes deterministic backend calculators to Gemini as AI tools.
 * When property_id is provided, reads live inputs from PostgreSQL; when explicit
 * inputs are provided, calculates purely without touching DB.
 */

const { z } = require('zod');
const {
  calculateTokenAllocationPure,
  calculateNAVPure,
  calculateRentalIncomePure,
  calculateEstimatedReturnPure,
  calculateExitProceedsPure,
} = require('../calculators/index');
const {
  toNum,
  roundTo,
  formatZodIssues,
  fetchJoinedProperty,
  requireDb,
  requireAuthenticatedUser,
} = require('./shared');

const tokenAllocSchema = z.object({
  property_id: z.coerce.number().int().positive().optional(),
  total_tokens: z.coerce.number().positive().optional(),
  token_price: z.coerce.number().positive().optional(),
  invest_amount: z.coerce.number().nonnegative(),
});

const navSchema = z.object({
  property_id: z.coerce.number().int().positive().optional(),
  current_valuation: z.coerce.number().nonnegative().optional(),
  total_tokens: z.coerce.number().positive().optional(),
  liabilities: z.coerce.number().nonnegative().optional(),
});

const rentalCalcSchema = z.object({
  property_id: z.coerce.number().int().positive().optional(),
  actual_rental_income: z.coerce.number().nonnegative().optional(),
  tokens_owned: z.coerce.number().nonnegative().optional(),
  total_tokens: z.coerce.number().positive().optional(),
  ownership_percentage: z.coerce.number().nonnegative().max(100).optional(),
  deductions: z.coerce.number().nonnegative().optional(),
});

const returnCalcSchema = z.object({
  initial_investment: z.coerce.number().nonnegative(),
  annual_rental_yield_pct: z.coerce.number().nonnegative().max(100).optional(),
  annual_appreciation_pct: z.coerce.number().min(-100).max(200).optional(),
  holding_years: z.coerce.number().positive().max(100).optional(),
});

const exitCalcSchema = z.object({
  tokens_to_sell: z.coerce.number().nonnegative(),
  sale_price_per_token: z.coerce.number().nonnegative(),
  platform_fee_pct: z.coerce.number().nonnegative().max(100).optional(),
  platform_fee_amount: z.coerce.number().nonnegative().optional(),
  tax_pct: z.coerce.number().nonnegative().max(100).optional(),
  tax_amount: z.coerce.number().nonnegative().optional(),
});

const ownershipMetricsSchema = z.object({
  property_id: z.coerce.number().int().positive(),
  tokens_owned: z.coerce.number().int().nonnegative(),
});

// ── A. calculateTokenAllocation ───────────────────────────────────────────────
const calculateTokenAllocation = {
  name: 'calculateTokenAllocation',
  description: 'Calculate whole tokens, actual investment cost, unallocated remainder, and ownership percentage.',
  allowedRoles: ['VISITOR', 'INVESTOR', 'BUILDER', 'ADMIN'],
  enabled: true,
  declaration: {
    name: 'calculateTokenAllocation',
    description: 'Deterministically calculate how many whole tokens an investment amount buys, actual investment cost, remainder, and ownership percentage. Provide either property_id + invest_amount or explicit total_tokens + token_price + invest_amount.',
    parameters: {
      type: 'object',
      properties: {
        property_id: { type: 'integer', description: 'Optional property ID to fetch token_price and total_tokens from DB.' },
        total_tokens: { type: 'number', description: 'Total property token supply (required if property_id omitted).' },
        token_price: { type: 'number', description: 'Price per token in INR (required if property_id omitted).' },
        invest_amount: { type: 'number', description: 'Investment amount in INR.' },
      },
      required: ['invest_amount'],
    },
  },
  async execute(args, context) {
    const parsed = tokenAllocSchema.safeParse(args || {});
    if (!parsed.success) {
      return { ok: false, error: `Invalid arguments — ${formatZodIssues(parsed.error)}` };
    }
    let { property_id, total_tokens, token_price, invest_amount } = parsed.data;
    let tokensRemaining = null;
    let propertyTitle = null;

    if (property_id !== undefined) {
      const dbErr = requireDb(context);
      if (dbErr) return dbErr;
      const row = await fetchJoinedProperty(context.db, { property_id });
      if (!row || row.ambiguous) {
        return { ok: false, error: `Property ID ${property_id} not found.` };
      }
      total_tokens = toNum(row.total_tokens);
      token_price = toNum(row.token_price);
      tokensRemaining = toNum(row.total_tokens_remaining);
      propertyTitle = row.title;
    }

    if (total_tokens === undefined || total_tokens === null || token_price === undefined || token_price === null) {
      return { ok: false, error: 'Provide either a valid property_id or both total_tokens and token_price.' };
    }

    try {
      const data = calculateTokenAllocationPure({
        totalTokens: total_tokens,
        tokenPrice: token_price,
        investAmount: invest_amount,
        tokensRemaining,
      });
      return { ok: true, data: { ...(propertyTitle ? { property_id, title: propertyTitle } : {}), ...data } };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  },
};

// ── B. calculateNAV ───────────────────────────────────────────────────────────
const calculateNAV = {
  name: 'calculateNAV',
  description: 'Calculate Net Asset Value (NAV) and NAV per token.',
  allowedRoles: ['VISITOR', 'INVESTOR', 'BUILDER', 'ADMIN'],
  enabled: true,
  declaration: {
    name: 'calculateNAV',
    description: 'Deterministically calculate Net Asset Value and NAV per token from property_id or explicit current_valuation, total_tokens, and optional liabilities.',
    parameters: {
      type: 'object',
      properties: {
        property_id: { type: 'integer', description: 'Optional property ID to read current_valuation and total_tokens from DB.' },
        current_valuation: { type: 'number', description: 'Current property valuation in INR.' },
        total_tokens: { type: 'number', description: 'Total eligible tokens.' },
        liabilities: { type: 'number', description: 'Outstanding liabilities in INR (optional, defaults to 0).' },
      },
      required: [],
    },
  },
  async execute(args, context) {
    const parsed = navSchema.safeParse(args || {});
    if (!parsed.success) {
      return { ok: false, error: `Invalid arguments — ${formatZodIssues(parsed.error)}` };
    }
    let { property_id, current_valuation, total_tokens, liabilities = 0 } = parsed.data;
    const inputSources = {};
    let propertyTitle = null;

    if (property_id !== undefined) {
      const dbErr = requireDb(context);
      if (dbErr) return dbErr;
      const row = await fetchJoinedProperty(context.db, { property_id });
      if (!row || row.ambiguous) {
        return { ok: false, error: `Property ID ${property_id} not found.` };
      }
      if (current_valuation === undefined) {
        current_valuation = toNum(row.current_valuation);
        inputSources.current_valuation = 'postgres:property_funding.current_valuation';
      }
      if (total_tokens === undefined) {
        total_tokens = toNum(row.total_tokens);
        inputSources.total_tokens = 'postgres:property_funding.total_tokens';
      }
      propertyTitle = row.title;
    }

    if (current_valuation === undefined || current_valuation === null || total_tokens === undefined || total_tokens === null) {
      return { ok: false, error: 'Provide either property_id or both current_valuation and total_tokens.' };
    }

    try {
      const data = calculateNAVPure({
        currentValuation: current_valuation,
        totalTokens: total_tokens,
        liabilities,
        inputSources,
      });
      return { ok: true, data: { ...(propertyTitle ? { property_id, title: propertyTitle } : {}), ...data } };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  },
};

// ── C. calculateRentalIncome ──────────────────────────────────────────────────
const calculateRentalIncome = {
  name: 'calculateRentalIncome',
  description: 'Calculate investor gross rental allocation, deductions, and net distribution.',
  allowedRoles: ['VISITOR', 'INVESTOR', 'BUILDER', 'ADMIN'],
  enabled: true,
  declaration: {
    name: 'calculateRentalIncome',
    description: 'Deterministically calculate an investor\'s gross rental allocation, deductions, and net distribution from actual rental income and token ownership (or ownership percentage).',
    parameters: {
      type: 'object',
      properties: {
        property_id: { type: 'integer', description: 'Optional property ID to read total_tokens and recorded actual total_rent_distributed.' },
        actual_rental_income: { type: 'number', description: 'Actual distributable rental income in INR.' },
        tokens_owned: { type: 'number', description: 'Number of tokens owned by investor.' },
        total_tokens: { type: 'number', description: 'Total tokens in property.' },
        ownership_percentage: { type: 'number', description: 'Ownership percentage (0-100) if tokens_owned/total_tokens not given.' },
        deductions: { type: 'number', description: 'Applicable deductions in INR (optional, default 0).' },
      },
      required: [],
    },
  },
  async execute(args, context) {
    const parsed = rentalCalcSchema.safeParse(args || {});
    if (!parsed.success) {
      return { ok: false, error: `Invalid arguments — ${formatZodIssues(parsed.error)}` };
    }
    let {
      property_id,
      actual_rental_income,
      tokens_owned,
      total_tokens,
      ownership_percentage,
      deductions = 0,
    } = parsed.data;
    let propertyTitle = null;

    if (property_id !== undefined) {
      const dbErr = requireDb(context);
      if (dbErr) return dbErr;
      const row = await fetchJoinedProperty(context.db, { property_id });
      if (!row || row.ambiguous) {
        return { ok: false, error: `Property ID ${property_id} not found.` };
      }
      if (total_tokens === undefined) total_tokens = toNum(row.total_tokens);
      if (actual_rental_income === undefined) {
        actual_rental_income = toNum(row.total_rent_distributed) ?? toNum(row.total_rent_received);
      }
      propertyTitle = row.title;
    }

    if (actual_rental_income === undefined || actual_rental_income === null) {
      return { ok: false, error: 'Provide actual_rental_income (or a property_id with recorded rental income).' };
    }

    try {
      const data = calculateRentalIncomePure({
        actualRentalIncome: actual_rental_income,
        tokensOwned: tokens_owned ?? null,
        totalTokens: total_tokens ?? null,
        ownershipPercentage: ownership_percentage ?? null,
        deductions,
        incomeBasis: 'actual',
      });
      return { ok: true, data: { ...(propertyTitle ? { property_id, title: propertyTitle } : {}), ...data } };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  },
};

// ── D. calculateEstimatedReturn ───────────────────────────────────────────────
const calculateEstimatedReturn = {
  name: 'calculateEstimatedReturn',
  description: 'Calculate illustrative hypothetical returns from explicit assumptions.',
  allowedRoles: ['VISITOR', 'INVESTOR', 'BUILDER', 'ADMIN'],
  enabled: true,
  declaration: {
    name: 'calculateEstimatedReturn',
    description: 'Deterministically calculate hypothetical illustrative returns (assumed rental income, assumed appreciation, total return, return %) based on explicit user-provided assumptions.',
    parameters: {
      type: 'object',
      properties: {
        initial_investment: { type: 'number', description: 'Initial investment amount in INR.' },
        annual_rental_yield_pct: { type: 'number', description: 'Assumed annual rental yield percentage (e.g. 8).' },
        annual_appreciation_pct: { type: 'number', description: 'Assumed annual property appreciation percentage (e.g. 6).' },
        holding_years: { type: 'number', description: 'Holding period in years (default 1).' },
      },
      required: ['initial_investment'],
    },
  },
  async execute(args, _context) {
    const parsed = returnCalcSchema.safeParse(args || {});
    if (!parsed.success) {
      return { ok: false, error: `Invalid arguments — ${formatZodIssues(parsed.error)}` };
    }
    try {
      const data = calculateEstimatedReturnPure({
        initialInvestment: parsed.data.initial_investment,
        annualRentalYieldPct: parsed.data.annual_rental_yield_pct ?? 0,
        annualAppreciationPct: parsed.data.annual_appreciation_pct ?? 0,
        holdingYears: parsed.data.holding_years ?? 1,
      });
      return { ok: true, data };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  },
};

// ── E. calculateExitProceeds ──────────────────────────────────────────────────
const calculateExitProceeds = {
  name: 'calculateExitProceeds',
  description: 'Calculate gross exit sale value and estimated net proceeds from explicit inputs.',
  allowedRoles: ['VISITOR', 'INVESTOR', 'BUILDER', 'ADMIN'],
  enabled: true,
  declaration: {
    name: 'calculateExitProceeds',
    description: 'Deterministically calculate gross exit sale value and estimated net proceeds given tokens_to_sell and sale_price_per_token. Does not invent platform fees or tax rates.',
    parameters: {
      type: 'object',
      properties: {
        tokens_to_sell: { type: 'number', description: 'Number of tokens being sold.' },
        sale_price_per_token: { type: 'number', description: 'User-entered sale price per token in INR.' },
        platform_fee_pct: { type: 'number', description: 'Optional explicit platform fee percentage (defaults to 0).' },
        platform_fee_amount: { type: 'number', description: 'Optional explicit platform fee INR amount.' },
        tax_pct: { type: 'number', description: 'Optional explicit tax percentage (defaults to 0).' },
        tax_amount: { type: 'number', description: 'Optional explicit tax INR amount.' },
      },
      required: ['tokens_to_sell', 'sale_price_per_token'],
    },
  },
  async execute(args, _context) {
    const parsed = exitCalcSchema.safeParse(args || {});
    if (!parsed.success) {
      return { ok: false, error: `Invalid arguments — ${formatZodIssues(parsed.error)}` };
    }
    try {
      const data = calculateExitProceedsPure({
        tokensToSell: parsed.data.tokens_to_sell,
        salePricePerToken: parsed.data.sale_price_per_token,
        platformFeePct: parsed.data.platform_fee_pct ?? 0,
        platformFeeAmount: parsed.data.platform_fee_amount ?? null,
        taxPct: parsed.data.tax_pct ?? 0,
        taxAmount: parsed.data.tax_amount ?? null,
      });
      return { ok: true, data };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  },
};

// ── F. calculateOwnershipMetrics (Investor-only helper) ───────────────────────
const calculateOwnershipMetrics = {
  name: 'calculateOwnershipMetrics',
  description: 'Calculate ownership percentage and illustrative annual return for a property position.',
  allowedRoles: ['INVESTOR'],
  enabled: true,
  declaration: {
    name: 'calculateOwnershipMetrics',
    description: 'Calculate ownership percentage and illustrative projected annual return for a given property_id and tokens_owned.',
    parameters: {
      type: 'object',
      properties: {
        property_id: { type: 'integer', description: 'The property ID.' },
        tokens_owned: { type: 'integer', description: 'Number of tokens owned.' },
      },
      required: ['property_id', 'tokens_owned'],
    },
  },
  async execute(args, context) {
    const dbErr = requireDb(context);
    if (dbErr) return dbErr;
    const auth = requireAuthenticatedUser(context, ['INVESTOR']);
    if (auth.error) return { ok: false, error: auth.error };

    const parsed = ownershipMetricsSchema.safeParse(args || {});
    if (!parsed.success) {
      return { ok: false, error: `Invalid arguments — ${formatZodIssues(parsed.error)}` };
    }

    const row = await fetchJoinedProperty(context.db, { property_id: parsed.data.property_id });
    if (!row || row.ambiguous) {
      return { ok: false, error: `Property ID ${parsed.data.property_id} not found.` };
    }
    const totalTokens = toNum(row.total_tokens);
    const tokenPrice = toNum(row.token_price);
    const netYield = toNum(row.net_yield);
    if (!totalTokens || totalTokens <= 0) {
      return { ok: false, error: 'Property total_tokens is unavailable.' };
    }

    const ownershipPct = roundTo((parsed.data.tokens_owned / totalTokens) * 100, 4);
    const positionValue = tokenPrice !== null ? roundTo(parsed.data.tokens_owned * tokenPrice, 2) : null;
    const estAnnualReturn =
      netYield !== null && positionValue !== null
        ? roundTo((positionValue * netYield) / 100, 2)
        : null;

    return {
      ok: true,
      data: {
        property_id: row.id,
        title: row.title,
        tokens_owned: parsed.data.tokens_owned,
        total_tokens: totalTokens,
        ownership_percentage: ownershipPct,
        position_value_at_token_price: positionValue,
        projected_net_yield_pct: netYield,
        illustrative_annual_return: estAnnualReturn,
        disclaimer: 'These calculations are illustrative estimates based on the assumptions provided. They are not guaranteed returns or investment advice.',
      },
    };
  },
};

module.exports = {
  calculateTokenAllocation,
  calculateNAV,
  calculateRentalIncome,
  calculateEstimatedReturn,
  calculateExitProceeds,
  calculateOwnershipMetrics,
};
