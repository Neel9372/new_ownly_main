/**
 * OWNLY AI — Phase 4: Live Property Information Tools (READ-ONLY)
 *
 * Implements the 10 property tools against live PostgreSQL tables:
 *   1. searchProperties
 *   2. getPropertyDetails
 *   3. getPropertyLocation
 *   4. getPropertyAmenities
 *   5. getPropertyValuation
 *   6. getPropertyRentalInformation
 *   7. getPropertyReraDetails
 *   8. getPropertyAvailability
 *   9. getPropertyInvestmentDetails
 *  10. comparePropertyInformation
 *
 * Security & data integrity rules:
 *   - Strictly read-only, parameterized SQL queries ($1, $2, ...).
 *   - Only queries columns verified in live PostgreSQL schema.
 *   - Never invents missing property values; null fields stay null.
 *   - Never claims a property is RERA-approved without verified supporting data.
 *   - Clearly separates actual rent received/distributed from projected rent/yield.
 */

const { z } = require('zod');
const { getReraPropertyById } = require('../../service/reraService');
const {
  requireDb,
  toNum,
  roundTo,
  formatDateIso,
  formatZodIssues,
  propertyLookupSchema,
  fetchJoinedProperty,
  resolveSingleProperty,
} = require('./shared');

const VALID_STATUSES = ['AVAILABLE', 'FUNDED', 'EXITED', 'UNDER_MAINTENANCE'];

const searchPropertiesSchema = z.object({
  query: z.string().trim().max(150).optional(),
  location: z.string().trim().max(120).optional(),
  property_type: z.string().trim().max(80).optional(),
  status: z.enum(VALID_STATUSES).optional(),
  min_price: z.coerce.number().nonnegative().optional(),
  max_price: z.coerce.number().positive().optional(),
  min_yield: z.coerce.number().nonnegative().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(20).optional(),
});

const comparePropertiesSchema = z
  .object({
    property_ids: z.array(z.coerce.number().int().positive()).min(2).max(4).optional(),
    titles: z.array(z.string().trim().min(2).max(200)).min(2).max(4).optional(),
  })
  .refine(
    d => (d.property_ids && d.property_ids.length >= 2) || (d.titles && d.titles.length >= 2),
    { message: 'Provide at least 2 property_ids or 2 titles to compare.' }
  );

function formatSummaryRow(r) {
  return {
    id: r.id,
    title: r.title,
    property_type: r.property_type,
    status: r.status,
    location: r.location,
    developer: r.developer,
    size_sqft: toNum(r.size_sqft),
    property_price: toNum(r.property_price),
    current_valuation: toNum(r.current_valuation),
    token_price: toNum(r.token_price),
    total_tokens: toNum(r.total_tokens),
    total_tokens_remaining: toNum(r.total_tokens_remaining),
    funding_percentage: toNum(r.funding_percentage),
    gross_yield_pct: toNum(r.gross_yield),
    net_yield_pct: toNum(r.net_yield),
    rera_id: r.rera_id || null,
    investment_tag: r.investment_tag || null,
  };
}

// ── 1. searchProperties ───────────────────────────────────────────────────────
const searchProperties = {
  name: 'searchProperties',
  description: 'Search and filter listed OWNLY properties by location, type, status, price range, or minimum yield.',
  allowedRoles: ['VISITOR', 'INVESTOR', 'BUILDER', 'ADMIN'],
  enabled: true,
  declaration: {
    name: 'searchProperties',
    description: 'Search live OWNLY properties from PostgreSQL. Supports filters for keyword query, location/city, property_type (Residential, Commercial, Hospitality, Mixed-Use), status (AVAILABLE, FUNDED, EXITED, UNDER_MAINTENANCE), min_price, max_price, min_yield, and limit.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Keyword to match title, location, or developer.' },
        location: { type: 'string', description: 'City or area filter (e.g. Mumbai, Pune, Bengaluru).' },
        property_type: { type: 'string', description: 'Property type (e.g. Residential, Commercial, Hospitality, Mixed-Use).' },
        status: { type: 'string', enum: VALID_STATUSES, description: 'Availability status filter.' },
        min_price: { type: 'number', description: 'Minimum property price in INR.' },
        max_price: { type: 'number', description: 'Maximum property price in INR.' },
        min_yield: { type: 'number', description: 'Minimum projected net yield percentage.' },
        limit: { type: 'integer', description: 'Maximum results to return (1-20, default 10).' },
      },
      required: [],
    },
  },
  async execute(args, context) {
    const dbErr = requireDb(context);
    if (dbErr) return dbErr;

    const parsed = searchPropertiesSchema.safeParse(args || {});
    if (!parsed.success) {
      return { ok: false, error: `Invalid searchProperties arguments — ${formatZodIssues(parsed.error)}` };
    }
    const f = parsed.data;
    if (f.min_price !== undefined && f.max_price !== undefined && f.min_price > f.max_price) {
      return { ok: false, error: 'Invalid price range: min_price cannot exceed max_price.' };
    }

    const conditions = [];
    const params = [];
    const pushParam = (val) => {
      params.push(val);
      return `$${params.length}`;
    };

    if (f.query) {
      const p = pushParam(`%${f.query}%`);
      conditions.push(`(p.title ILIKE ${p} OR p.location ILIKE ${p} OR p.developer ILIKE ${p})`);
    }
    if (f.location) {
      conditions.push(`p.location ILIKE ${pushParam(`%${f.location}%`)}`);
    }
    if (f.property_type) {
      conditions.push(`p.property_type ILIKE ${pushParam(`%${f.property_type}%`)}`);
    }
    if (f.status) {
      conditions.push(`p.status = ${pushParam(f.status)}`);
    }
    if (f.min_price !== undefined) {
      conditions.push(`pf.property_price >= ${pushParam(f.min_price)}`);
    }
    if (f.max_price !== undefined) {
      conditions.push(`pf.property_price <= ${pushParam(f.max_price)}`);
    }
    if (f.min_yield !== undefined) {
      conditions.push(`pf.net_yield >= ${pushParam(f.min_yield)}`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const limitVal = f.limit || 10;
    const limitParam = pushParam(limitVal);

    const sql = `
      SELECT p.id, p.title, p.property_type, p.status, p.size_sqft, p.location,
             p.developer, p.rera_id,
             pf.property_price, pf.gross_yield, pf.net_yield,
             pfu.total_tokens, pfu.token_price, pfu.total_tokens_remaining,
             pfu.funding_percentage, pfu.current_valuation,
             pm.investment_tag
      FROM properties p
      LEFT JOIN property_financials pf ON p.id = pf.property_id
      LEFT JOIN property_funding pfu ON p.id = pfu.property_id
      LEFT JOIN property_media pm ON p.id = pm.property_id
      ${whereClause}
      ORDER BY p.id ASC
      LIMIT ${limitParam}
    `;

    const result = await context.db.query(sql, params);
    const rows = (result.rows || []).map(formatSummaryRow);

    return {
      ok: true,
      data: {
        found: rows.length,
        properties: rows,
        message: rows.length === 0
          ? 'No properties matched the specified criteria.'
          : `Found ${rows.length} property listing(s).`,
        note: 'All yield figures are projected metrics stored in property_financials; they are not guaranteed returns.',
      },
    };
  },
};

// ── 2. getPropertyDetails ─────────────────────────────────────────────────────
const getPropertyDetails = {
  name: 'getPropertyDetails',
  description: 'Get full factual details for a specific property by ID or title.',
  allowedRoles: ['VISITOR', 'INVESTOR', 'BUILDER', 'ADMIN'],
  enabled: true,
  declaration: {
    name: 'getPropertyDetails',
    description: 'Retrieve full factual details (overview, financials, token funding, leasing, and RERA ID) for a specific property by property_id or title.',
    parameters: {
      type: 'object',
      properties: {
        property_id: { type: 'integer', description: 'Property ID.' },
        title: { type: 'string', description: 'Property title or partial title.' },
      },
      required: [],
    },
  },
  async execute(args, context) {
    const resolved = await resolveSingleProperty(args, context);
    if (resolved.errorResponse) return resolved.errorResponse;
    const r = resolved.row;
    const totalTokens = toNum(r.total_tokens);
    const currentValuation = toNum(r.current_valuation);

    return {
      ok: true,
      data: {
        found: true,
        property: {
          id: r.id,
          title: r.title,
          property_type: r.property_type,
          status: r.status,
          location: r.location,
          developer: r.developer,
          description: r.description || null,
          size_sqft: toNum(r.size_sqft),
          building_age_years: toNum(r.building_age),
          total_floors: toNum(r.total_floors),
          amenities: r.amenities || null,
          rera_id: r.rera_id || null,
          investment_tag: r.investment_tag || null,
        },
        financials: {
          property_price: toNum(r.property_price),
          transaction_costs: toNum(r.transaction_costs),
          total_investment_cost: toNum(r.total_investment_cost),
          price_per_sqft: toNum(r.price_per_sqft),
          projected_gross_yield_pct: toNum(r.gross_yield),
          projected_net_yield_pct: toNum(r.net_yield),
          projected_annual_appreciation_pct: toNum(r.annual_appreciation),
          predicted_roi_pct: toNum(r.predicted_roi),
        },
        funding: {
          total_tokens: totalTokens,
          token_price: toNum(r.token_price),
          current_valuation: currentValuation,
          nav_per_token: totalTokens && currentValuation !== null ? roundTo(currentValuation / totalTokens, 2) : null,
          funded_amount: toNum(r.funded_amount),
          funding_percentage: toNum(r.funding_percentage),
          investor_count: toNum(r.investor_count),
          total_tokens_sold: toNum(r.total_tokens_sold),
          total_tokens_remaining: toNum(r.total_tokens_remaining),
          funding_closing_date: formatDateIso(r.funding_closing_date),
        },
        leasing: {
          leasing_strategy: r.leasing_strategy || null,
          occupancy_rate_pct: toNum(r.occupancy_rate),
          projected_annual_rent: toNum(r.projected_annual_rent),
          actual_total_rent_received: toNum(r.total_rent_received),
          actual_total_rent_distributed: toNum(r.total_rent_distributed),
          rental_payment_schedule: formatDateIso(r.rental_payment_schedule),
          property_manager: r.property_manager || null,
          property_manager_fee: toNum(r.property_manager_fee),
        },
      },
    };
  },
};

// ── 3. getPropertyLocation ────────────────────────────────────────────────────
const getPropertyLocation = {
  name: 'getPropertyLocation',
  description: 'Get location, developer, size, age, and building structure details for a property.',
  allowedRoles: ['VISITOR', 'INVESTOR', 'BUILDER', 'ADMIN'],
  enabled: true,
  declaration: {
    name: 'getPropertyLocation',
    description: 'Retrieve location and physical building details (address/area, property type, size in sqft, floors, building age, developer) for a specific property.',
    parameters: {
      type: 'object',
      properties: {
        property_id: { type: 'integer', description: 'Property ID.' },
        title: { type: 'string', description: 'Property title or partial title.' },
      },
      required: [],
    },
  },
  async execute(args, context) {
    const resolved = await resolveSingleProperty(args, context);
    if (resolved.errorResponse) return resolved.errorResponse;
    const r = resolved.row;
    return {
      ok: true,
      data: {
        found: true,
        property_id: r.id,
        title: r.title,
        location: r.location || null,
        property_type: r.property_type || null,
        developer: r.developer || null,
        size_sqft: toNum(r.size_sqft),
        building_age_years: toNum(r.building_age),
        total_floors: toNum(r.total_floors),
      },
    };
  },
};

// ── 4. getPropertyAmenities ───────────────────────────────────────────────────
const getPropertyAmenities = {
  name: 'getPropertyAmenities',
  description: 'Get listed amenities for a specific property.',
  allowedRoles: ['VISITOR', 'INVESTOR', 'BUILDER', 'ADMIN'],
  enabled: true,
  declaration: {
    name: 'getPropertyAmenities',
    description: 'Retrieve the amenities list recorded for a specific OWNLY property.',
    parameters: {
      type: 'object',
      properties: {
        property_id: { type: 'integer', description: 'Property ID.' },
        title: { type: 'string', description: 'Property title or partial title.' },
      },
      required: [],
    },
  },
  async execute(args, context) {
    const resolved = await resolveSingleProperty(args, context);
    if (resolved.errorResponse) return resolved.errorResponse;
    const r = resolved.row;
    const amenitiesList = r.amenities
      ? String(r.amenities).split(',').map(s => s.trim()).filter(Boolean)
      : [];
    return {
      ok: true,
      data: {
        found: true,
        property_id: r.id,
        title: r.title,
        location: r.location,
        amenities_raw: r.amenities || null,
        amenities: amenitiesList,
        message: amenitiesList.length === 0 ? 'No amenities are recorded for this property.' : undefined,
      },
    };
  },
};

// ── 5. getPropertyValuation ───────────────────────────────────────────────────
const getPropertyValuation = {
  name: 'getPropertyValuation',
  description: 'Get property valuation, price per sqft, token price, and NAV per token.',
  allowedRoles: ['VISITOR', 'INVESTOR', 'BUILDER', 'ADMIN'],
  enabled: true,
  declaration: {
    name: 'getPropertyValuation',
    description: 'Retrieve recorded valuation, property price, price per sqft, total investment cost, token price, and derived NAV per token for a property.',
    parameters: {
      type: 'object',
      properties: {
        property_id: { type: 'integer', description: 'Property ID.' },
        title: { type: 'string', description: 'Property title or partial title.' },
      },
      required: [],
    },
  },
  async execute(args, context) {
    const resolved = await resolveSingleProperty(args, context);
    if (resolved.errorResponse) return resolved.errorResponse;
    const r = resolved.row;
    const totalTokens = toNum(r.total_tokens);
    const currentValuation = toNum(r.current_valuation);
    const navPerToken = totalTokens && currentValuation !== null
      ? roundTo(currentValuation / totalTokens, 2)
      : null;

    return {
      ok: true,
      data: {
        found: true,
        property_id: r.id,
        title: r.title,
        property_price: toNum(r.property_price),
        current_valuation: currentValuation,
        price_per_sqft: toNum(r.price_per_sqft),
        transaction_costs: toNum(r.transaction_costs),
        total_investment_cost: toNum(r.total_investment_cost),
        total_tokens: totalTokens,
        token_price: toNum(r.token_price),
        nav_per_token: navPerToken,
        projected_annual_appreciation_pct: toNum(r.annual_appreciation),
        predicted_roi_pct: toNum(r.predicted_roi),
        note: 'current_valuation and property_price come from property_funding and property_financials. Outstanding liabilities are not tracked in the database.',
      },
    };
  },
};

// ── 6. getPropertyRentalInformation ───────────────────────────────────────────
const getPropertyRentalInformation = {
  name: 'getPropertyRentalInformation',
  description: 'Get projected rental yield and actual recorded rental distributions for a property.',
  allowedRoles: ['VISITOR', 'INVESTOR', 'BUILDER', 'ADMIN'],
  enabled: true,
  declaration: {
    name: 'getPropertyRentalInformation',
    description: 'Retrieve rental information for a property, clearly distinguishing actual recorded rental income/distributions from projected yield and projected annual rent.',
    parameters: {
      type: 'object',
      properties: {
        property_id: { type: 'integer', description: 'Property ID.' },
        title: { type: 'string', description: 'Property title or partial title.' },
      },
      required: [],
    },
  },
  async execute(args, context) {
    const resolved = await resolveSingleProperty(args, context);
    if (resolved.errorResponse) return resolved.errorResponse;
    const r = resolved.row;

    const distRes = await context.db.query(
      `SELECT id, total_rental_amount, month, year, distributed_at
       FROM rental_distributions
       WHERE property_id = $1
       ORDER BY year DESC, distributed_at DESC
       LIMIT 12`,
      [r.id]
    );
    const distributions = (distRes.rows || []).map(d => ({
      id: d.id,
      month: d.month,
      year: d.year,
      total_rental_amount: toNum(d.total_rental_amount),
      distributed_at: formatDateIso(d.distributed_at),
    }));

    return {
      ok: true,
      data: {
        found: true,
        property_id: r.id,
        title: r.title,
        actual_recorded: {
          total_rent_received: toNum(r.total_rent_received),
          total_rent_distributed: toNum(r.total_rent_distributed),
          distribution_count: distributions.length,
          recent_distributions: distributions,
        },
        projected_estimates: {
          leasing_strategy: r.leasing_strategy || null,
          occupancy_rate_pct: toNum(r.occupancy_rate),
          projected_annual_rent: toNum(r.projected_annual_rent),
          projected_gross_yield_pct: toNum(r.gross_yield),
          projected_net_yield_pct: toNum(r.net_yield),
          rental_payment_schedule: formatDateIso(r.rental_payment_schedule),
          property_manager: r.property_manager || null,
          property_manager_fee: toNum(r.property_manager_fee),
        },
        disclaimer: 'Projected annual rent and yields are estimates only; only total_rent_received, total_rent_distributed, and rental_distributions reflect actual recorded income.',
      },
    };
  },
};

// ── 7. getPropertyReraDetails ─────────────────────────────────────────────────
const getPropertyReraDetails = {
  name: 'getPropertyReraDetails',
  description: 'Get RERA registration ID recorded for a property and verification caveats.',
  allowedRoles: ['VISITOR', 'INVESTOR', 'BUILDER', 'ADMIN'],
  enabled: true,
  declaration: {
    name: 'getPropertyReraDetails',
    description: 'Retrieve the recorded RERA ID for a property from PostgreSQL and check whether it appears in OWNLY\'s static RERA reference dataset. Never claim live government RERA approval unless verified.',
    parameters: {
      type: 'object',
      properties: {
        property_id: { type: 'integer', description: 'Property ID.' },
        title: { type: 'string', description: 'Property title or partial title.' },
      },
      required: [],
    },
  },
  async execute(args, context) {
    const resolved = await resolveSingleProperty(args, context);
    if (resolved.errorResponse) return resolved.errorResponse;
    const r = resolved.row;
    const reraId = r.rera_id || null;
    const referenceRecord = reraId ? getReraPropertyById(reraId) : null;

    return {
      ok: true,
      data: {
        found: true,
        property_id: r.id,
        title: r.title,
        developer: r.developer || null,
        location: r.location || null,
        rera_id: reraId,
        has_recorded_rera_id: Boolean(reraId),
        static_reference_match: referenceRecord
          ? {
              matched: true,
              rera_status: referenceRecord.rera_status,
              reference_title: referenceRecord.title,
              reference_developer: referenceRecord.developer,
              completion_date: referenceRecord.completion_date || null,
            }
          : { matched: false },
        verification_note: reraId
          ? 'The rera_id is recorded in OWNLY\'s PostgreSQL properties table. OWNLY does not connect to a live government MahaRERA/RERA API, so live regulatory approval must be independently verified on the state RERA portal.'
          : 'No RERA registration ID is recorded for this property in the database. Do not describe it as RERA-registered or RERA-approved.',
      },
    };
  },
};

// ── 8. getPropertyAvailability ────────────────────────────────────────────────
const getPropertyAvailability = {
  name: 'getPropertyAvailability',
  description: 'Check property availability status, remaining tokens, and funding progress.',
  allowedRoles: ['VISITOR', 'INVESTOR', 'BUILDER', 'ADMIN'],
  enabled: true,
  declaration: {
    name: 'getPropertyAvailability',
    description: 'Check whether a property is currently AVAILABLE for investment, how many tokens remain, total tokens sold, funding percentage, and closing date.',
    parameters: {
      type: 'object',
      properties: {
        property_id: { type: 'integer', description: 'Property ID.' },
        title: { type: 'string', description: 'Property title or partial title.' },
      },
      required: [],
    },
  },
  async execute(args, context) {
    const resolved = await resolveSingleProperty(args, context);
    if (resolved.errorResponse) return resolved.errorResponse;
    const r = resolved.row;
    const remaining = toNum(r.total_tokens_remaining);
    const isAvailable = r.status === 'AVAILABLE' && (remaining === null || remaining > 0);

    return {
      ok: true,
      data: {
        found: true,
        property_id: r.id,
        title: r.title,
        status: r.status,
        is_available_for_investment: isAvailable,
        total_tokens: toNum(r.total_tokens),
        total_tokens_sold: toNum(r.total_tokens_sold),
        total_tokens_remaining: remaining,
        funding_percentage: toNum(r.funding_percentage),
        funded_amount: toNum(r.funded_amount),
        investor_count: toNum(r.investor_count),
        funding_closing_date: formatDateIso(r.funding_closing_date),
      },
    };
  },
};

// ── 9. getPropertyInvestmentDetails ───────────────────────────────────────────
const getPropertyInvestmentDetails = {
  name: 'getPropertyInvestmentDetails',
  description: 'Get token price, minimum investment (1 whole token), transaction costs, and funding terms.',
  allowedRoles: ['VISITOR', 'INVESTOR', 'BUILDER', 'ADMIN'],
  enabled: true,
  declaration: {
    name: 'getPropertyInvestmentDetails',
    description: 'Retrieve investment parameters for a property: token price, minimum investment based on 1 whole token, transaction costs, total investment cost, and remaining tokens.',
    parameters: {
      type: 'object',
      properties: {
        property_id: { type: 'integer', description: 'Property ID.' },
        title: { type: 'string', description: 'Property title or partial title.' },
      },
      required: [],
    },
  },
  async execute(args, context) {
    const resolved = await resolveSingleProperty(args, context);
    if (resolved.errorResponse) return resolved.errorResponse;
    const r = resolved.row;
    const tokenPrice = toNum(r.token_price);

    return {
      ok: true,
      data: {
        found: true,
        property_id: r.id,
        title: r.title,
        status: r.status,
        token_price: tokenPrice,
        minimum_tokens_per_purchase: 1,
        minimum_investment_inr: tokenPrice,
        minimum_investment_basis: 'OWNLY investment API requires a positive whole integer number of tokens (tokens_to_buy >= 1).',
        total_tokens: toNum(r.total_tokens),
        total_tokens_remaining: toNum(r.total_tokens_remaining),
        property_price: toNum(r.property_price),
        transaction_costs: toNum(r.transaction_costs),
        total_investment_cost: toNum(r.total_investment_cost),
        funding_closing_date: formatDateIso(r.funding_closing_date),
        requirements_to_invest: ['Verified KYC (kyc_status = VERIFIED)', 'Connected MetaMask wallet (wallet_status = CONNECTED)', 'Property status AVAILABLE'],
      },
    };
  },
};

// ── 10. comparePropertyInformation ────────────────────────────────────────────
const comparePropertyInformation = {
  name: 'comparePropertyInformation',
  description: 'Compare factual details of 2 to 4 properties side by side.',
  allowedRoles: ['VISITOR', 'INVESTOR', 'BUILDER', 'ADMIN'],
  enabled: true,
  declaration: {
    name: 'comparePropertyInformation',
    description: 'Compare factual metrics (location, type, status, price, token price, remaining tokens, yields, RERA ID) of 2 to 4 OWNLY properties by property_ids or titles. Does not recommend one over another.',
    parameters: {
      type: 'object',
      properties: {
        property_ids: {
          type: 'array',
          items: { type: 'integer' },
          description: 'List of 2 to 4 property IDs to compare.',
        },
        titles: {
          type: 'array',
          items: { type: 'string' },
          description: 'List of 2 to 4 property titles to compare.',
        },
      },
      required: [],
    },
  },
  async execute(args, context) {
    const dbErr = requireDb(context);
    if (dbErr) return dbErr;

    const parsed = comparePropertiesSchema.safeParse(args || {});
    if (!parsed.success) {
      return { ok: false, error: `Invalid comparePropertyInformation arguments — ${formatZodIssues(parsed.error)}` };
    }

    const items = [];
    const notFound = [];

    if (parsed.data.property_ids) {
      for (const id of parsed.data.property_ids) {
        const row = await fetchJoinedProperty(context.db, { property_id: id });
        if (!row || row.ambiguous) notFound.push(id);
        else items.push(row);
      }
    } else if (parsed.data.titles) {
      for (const title of parsed.data.titles) {
        const row = await fetchJoinedProperty(context.db, { title });
        if (!row || row.ambiguous) notFound.push(title);
        else items.push(row);
      }
    }

    if (items.length < 2) {
      return {
        ok: true,
        data: {
          found: items.length,
          not_found: notFound,
          message: 'Could not resolve at least two distinct properties to compare.',
        },
      };
    }

    return {
      ok: true,
      data: {
        found: items.length,
        not_found: notFound,
        comparison: items.map(r => ({
          ...formatSummaryRow(r),
          size_sqft: toNum(r.size_sqft),
          projected_annual_rent: toNum(r.projected_annual_rent),
          actual_total_rent_distributed: toNum(r.total_rent_distributed),
          occupancy_rate_pct: toNum(r.occupancy_rate),
          predicted_roi_pct: toNum(r.predicted_roi),
          funding_closing_date: formatDateIso(r.funding_closing_date),
        })),
        note: 'Factual comparison only — OWNLY Assistant does not recommend or rank investments.',
      },
    };
  },
};

module.exports = {
  searchProperties,
  getPropertyDetails,
  getPropertyLocation,
  getPropertyAmenities,
  getPropertyValuation,
  getPropertyRentalInformation,
  getPropertyReraDetails,
  getPropertyAvailability,
  getPropertyInvestmentDetails,
  comparePropertyInformation,
  VALID_STATUSES,
};
