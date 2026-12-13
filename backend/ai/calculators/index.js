/**
 * OWNLY AI — Phase 7: Deterministic Financial & Investment Calculators
 *
 * Pure, deterministic calculation functions with explicit input validation,
 * zero / division-by-zero guards, decimal precision control, INR currency
 * formatting, and documented formulas.
 *
 * Rules:
 *   - Never invent database values, tax rates, brokerage fees, or exit charges.
 *   - Whole-token allocation follows investmentController.js
 *     (tokens_to_buy must be a non-negative integer floor(amount / tokenPrice)).
 *   - Rental allocation follows rentalController.js pro-rata distribution
 *     ((tokens_owned / total_tokens) * total_rental_amount).
 */

const { roundTo } = require('../tools/shared');

const RETURN_DISCLAIMER =
  'These calculations are illustrative estimates based on the assumptions provided. They are not guaranteed returns or investment advice.';

function formatINR(amount) {
  if (amount === null || amount === undefined || !Number.isFinite(Number(amount))) return null;
  const n = Number(amount);
  const sign = n < 0 ? '-' : '';
  return `${sign}₹${Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function assertFiniteNonNeg(val, name) {
  if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) {
    throw new Error(`${name} must be a finite non-negative number.`);
  }
}

function assertFinitePositive(val, name) {
  if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0) {
    throw new Error(`${name} must be a finite number greater than 0.`);
  }
}

/**
 * A. Token Allocation Calculator
 * Formula:
 *   tokens = floor(investAmount / tokenPrice)
 *   actualInvestment = tokens * tokenPrice
 *   remainingAmount = investAmount - actualInvestment
 *   ownershipPercentage = (tokens / totalTokens) * 100
 */
function calculateTokenAllocationPure({
  totalTokens,
  tokenPrice,
  investAmount,
  tokensRemaining = null,
}) {
  assertFinitePositive(totalTokens, 'total_tokens');
  assertFinitePositive(tokenPrice, 'token_price');
  assertFiniteNonNeg(investAmount, 'invest_amount');
  if (tokensRemaining !== null) {
    assertFiniteNonNeg(tokensRemaining, 'tokens_remaining');
  }

  let tokens = Math.floor(investAmount / tokenPrice);
  let cappedByAvailability = false;
  if (tokensRemaining !== null && tokens > tokensRemaining) {
    tokens = Math.floor(tokensRemaining);
    cappedByAvailability = true;
  }

  const actualInvestment = roundTo(tokens * tokenPrice, 2);
  const remainingAmount = roundTo(investAmount - actualInvestment, 2);
  const ownershipPercentage = roundTo((tokens / totalTokens) * 100, 4);

  return {
    tokens,
    invest_amount_requested: roundTo(investAmount, 2),
    actual_investment_amount: actualInvestment,
    actual_investment_formatted: formatINR(actualInvestment),
    remaining_investment_amount: remainingAmount,
    remaining_investment_formatted: formatINR(remainingAmount),
    ownership_percentage: ownershipPercentage,
    token_price: roundTo(tokenPrice, 2),
    total_tokens: totalTokens,
    capped_by_availability: cappedByAvailability,
    formula: 'tokens = floor(invest_amount / token_price); ownership_percentage = (tokens / total_tokens) * 100',
  };
}

/**
 * B. NAV Calculator
 * Formula:
 *   netAssetValue = currentValuation - liabilities
 *   navPerToken = netAssetValue / totalTokens
 */
function calculateNAVPure({
  currentValuation,
  totalTokens,
  liabilities = 0,
  inputSources = {},
}) {
  assertFiniteNonNeg(currentValuation, 'current_valuation');
  assertFinitePositive(totalTokens, 'total_tokens');
  assertFiniteNonNeg(liabilities, 'liabilities');

  const nav = roundTo(currentValuation - liabilities, 2);
  const navPerToken = roundTo(nav / totalTokens, 2);

  return {
    current_valuation: roundTo(currentValuation, 2),
    liabilities: roundTo(liabilities, 2),
    net_asset_value: nav,
    net_asset_value_formatted: formatINR(nav),
    total_tokens: totalTokens,
    nav_per_token: navPerToken,
    nav_per_token_formatted: formatINR(navPerToken),
    formula: 'nav = current_valuation - liabilities; nav_per_token = nav / total_tokens',
    input_sources: {
      current_valuation: inputSources.current_valuation || 'explicit_input',
      liabilities: inputSources.liabilities || (liabilities === 0 ? 'default_zero (not tracked in DB)' : 'explicit_input'),
      total_tokens: inputSources.total_tokens || 'explicit_input',
    },
  };
}

/**
 * C. Rental Income Calculator
 * Formula:
 *   ownershipFraction = tokensOwned / totalTokens (or ownershipPercentage / 100)
 *   grossRentalAllocation = actualRentalIncome * ownershipFraction
 *   netInvestorDistribution = max(0, grossRentalAllocation - deductions)
 */
function calculateRentalIncomePure({
  actualRentalIncome,
  tokensOwned = null,
  totalTokens = null,
  ownershipPercentage = null,
  deductions = 0,
  incomeBasis = 'actual',
}) {
  assertFiniteNonNeg(actualRentalIncome, 'actual_rental_income');
  assertFiniteNonNeg(deductions, 'deductions');

  let fraction;
  let resolvedPct;

  if (tokensOwned !== null && totalTokens !== null) {
    assertFiniteNonNeg(tokensOwned, 'tokens_owned');
    assertFinitePositive(totalTokens, 'total_tokens');
    if (tokensOwned > totalTokens) {
      throw new Error('tokens_owned cannot exceed total_tokens.');
    }
    fraction = tokensOwned / totalTokens;
    resolvedPct = roundTo(fraction * 100, 4);
  } else if (ownershipPercentage !== null) {
    assertFiniteNonNeg(ownershipPercentage, 'ownership_percentage');
    if (ownershipPercentage > 100) {
      throw new Error('ownership_percentage cannot exceed 100.');
    }
    fraction = ownershipPercentage / 100;
    resolvedPct = roundTo(ownershipPercentage, 4);
  } else {
    throw new Error('Provide either (tokens_owned and total_tokens) or ownership_percentage.');
  }

  const grossAllocation = roundTo(actualRentalIncome * fraction, 2);
  const appliedDeductions = roundTo(deductions, 2);
  const netDistribution = roundTo(Math.max(0, grossAllocation - appliedDeductions), 2);

  return {
    income_basis: incomeBasis,
    actual_rental_income: roundTo(actualRentalIncome, 2),
    ownership_percentage: resolvedPct,
    gross_rental_allocation: grossAllocation,
    gross_rental_allocation_formatted: formatINR(grossAllocation),
    deductions: appliedDeductions,
    deductions_formatted: formatINR(appliedDeductions),
    net_investor_distribution: netDistribution,
    net_investor_distribution_formatted: formatINR(netDistribution),
    formula: 'gross = actual_rental_income * (tokens_owned / total_tokens); net = max(0, gross - deductions)',
  };
}

/**
 * D. Return Calculator (Illustrative only)
 * Formula:
 *   assumed_rental_income = initial_investment * (annual_rental_yield_pct / 100) * holding_years
 *   assumed_appreciation = initial_investment * ((1 + annual_appreciation_pct / 100)^holding_years - 1)
 *   estimated_total_return = assumed_rental_income + assumed_appreciation
 *   estimated_return_percentage = (estimated_total_return / initial_investment) * 100
 */
function calculateEstimatedReturnPure({
  initialInvestment,
  annualRentalYieldPct = 0,
  annualAppreciationPct = 0,
  holdingYears = 1,
}) {
  assertFiniteNonNeg(initialInvestment, 'initial_investment');
  assertFiniteNonNeg(annualRentalYieldPct, 'annual_rental_yield_pct');
  if (typeof annualAppreciationPct !== 'number' || !Number.isFinite(annualAppreciationPct) || annualAppreciationPct < -100) {
    throw new Error('annual_appreciation_pct must be a finite number >= -100.');
  }
  assertFinitePositive(holdingYears, 'holding_years');

  const assumedRentalIncome = roundTo(
    initialInvestment * (annualRentalYieldPct / 100) * holdingYears,
    2
  );
  const compoundedFactor = (1 + annualAppreciationPct / 100) ** holdingYears - 1;
  const assumedAppreciation = roundTo(initialInvestment * compoundedFactor, 2);
  const estimatedTotalReturn = roundTo(assumedRentalIncome + assumedAppreciation, 2);
  const estimatedReturnPct = initialInvestment > 0
    ? roundTo((estimatedTotalReturn / initialInvestment) * 100, 2)
    : 0;
  const projectedTotalValue = roundTo(initialInvestment + estimatedTotalReturn, 2);

  return {
    initial_investment: roundTo(initialInvestment, 2),
    initial_investment_formatted: formatINR(initialInvestment),
    holding_years: holdingYears,
    assumptions: {
      annual_rental_yield_pct: annualRentalYieldPct,
      annual_appreciation_pct: annualAppreciationPct,
    },
    assumed_rental_income: assumedRentalIncome,
    assumed_rental_income_formatted: formatINR(assumedRentalIncome),
    assumed_appreciation: assumedAppreciation,
    assumed_appreciation_formatted: formatINR(assumedAppreciation),
    estimated_total_return: estimatedTotalReturn,
    estimated_total_return_formatted: formatINR(estimatedTotalReturn),
    estimated_return_percentage: estimatedReturnPct,
    projected_total_value: projectedTotalValue,
    formula: 'rental = P * (yield/100) * years; appreciation = P * ((1 + appr/100)^years - 1); total = rental + appreciation',
    disclaimer: RETURN_DISCLAIMER,
  };
}

/**
 * E. Exit Calculation
 * Formula:
 *   gross_sale_value = tokens_to_sell * sale_price_per_token
 *   platform_fees = explicit fee amount (or gross * fee_pct / 100), defaults to 0 (unconfigured)
 *   applicable_taxes = explicit tax amount (or gain/gross * tax_pct / 100), defaults to 0 (unconfigured)
 *   estimated_net_proceeds = max(0, gross_sale_value - platform_fees - applicable_taxes)
 */
function calculateExitProceedsPure({
  tokensToSell,
  salePricePerToken,
  platformFeePct = 0,
  platformFeeAmount = null,
  taxPct = 0,
  taxAmount = null,
}) {
  assertFiniteNonNeg(tokensToSell, 'tokens_to_sell');
  assertFiniteNonNeg(salePricePerToken, 'sale_price_per_token');
  assertFiniteNonNeg(platformFeePct, 'platform_fee_pct');
  assertFiniteNonNeg(taxPct, 'tax_pct');
  if (platformFeePct > 100) throw new Error('platform_fee_pct cannot exceed 100.');
  if (taxPct > 100) throw new Error('tax_pct cannot exceed 100.');
  if (platformFeeAmount !== null) assertFiniteNonNeg(platformFeeAmount, 'platform_fee_amount');
  if (taxAmount !== null) assertFiniteNonNeg(taxAmount, 'tax_amount');

  const grossSaleValue = roundTo(tokensToSell * salePricePerToken, 2);
  const platformFees = platformFeeAmount !== null
    ? roundTo(platformFeeAmount, 2)
    : roundTo((grossSaleValue * platformFeePct) / 100, 2);
  const applicableTaxes = taxAmount !== null
    ? roundTo(taxAmount, 2)
    : roundTo((grossSaleValue * taxPct) / 100, 2);
  const estimatedNetProceeds = roundTo(Math.max(0, grossSaleValue - platformFees - applicableTaxes), 2);

  return {
    tokens_to_sell: tokensToSell,
    sale_price_per_token: roundTo(salePricePerToken, 2),
    gross_sale_value: grossSaleValue,
    gross_sale_value_formatted: formatINR(grossSaleValue),
    platform_fees: platformFees,
    platform_fees_formatted: formatINR(platformFees),
    applicable_taxes: applicableTaxes,
    applicable_taxes_formatted: formatINR(applicableTaxes),
    estimated_net_proceeds: estimatedNetProceeds,
    estimated_net_proceeds_formatted: formatINR(estimatedNetProceeds),
    fees_configured_in_platform: false,
    taxes_configured_in_platform: false,
    formula: 'gross = tokens_to_sell * sale_price_per_token; net = max(0, gross - platform_fees - applicable_taxes)',
    note: 'OWNLY does not currently have an approved platform exit fee schedule or tax rate configured; fees and taxes default to 0 unless explicitly supplied.',
  };
}

module.exports = {
  RETURN_DISCLAIMER,
  formatINR,
  calculateTokenAllocationPure,
  calculateNAVPure,
  calculateRentalIncomePure,
  calculateEstimatedReturnPure,
  calculateExitProceedsPure,
};
