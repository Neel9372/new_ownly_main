/**
 * OWNLY AI — Shared Tool Helpers
 *
 * Common validation, numeric conversion, DB guard, and formatting helpers
 * shared across Phase 4–7 tools so no validation or DB logic is duplicated.
 */

const { z } = require('zod');

const VALID_ROLES = new Set(['VISITOR', 'INVESTOR', 'BUILDER', 'ADMIN']);

function requireDb(context) {
  if (!context || !context.db || typeof context.db.query !== 'function') {
    return { ok: false, error: 'Database connection is unavailable.' };
  }
  return null;
}

function toNum(val) {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function roundTo(val, decimals = 2) {
  if (val === null || val === undefined || !Number.isFinite(val)) return null;
  const factor = 10 ** decimals;
  return Math.round((val + Number.EPSILON) * factor) / factor;
}

function formatDateIso(val) {
  if (!val) return null;
  if (val instanceof Date) {
    const y = val.getFullYear();
    const m = String(val.getMonth() + 1).padStart(2, '0');
    const d = String(val.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return String(val).slice(0, 10);
}

function formatZodIssues(zodError) {
  return zodError.issues
    .map(i => `${i.path.join('.') || 'args'}: ${i.message}`)
    .join('; ');
}

/**
 * Resolve an authenticated user ID strictly from server context (never LLM args).
 * Returns { userId, role } or { error }.
 */
function requireAuthenticatedUser(context, allowedRoles = ['INVESTOR', 'BUILDER', 'ADMIN']) {
  const userId = Number(context?.userId);
  const role = VALID_ROLES.has(context?.role) ? context.role : 'VISITOR';
  if (!Number.isInteger(userId) || userId <= 0 || role === 'VISITOR') {
    return {
      error: 'Authentication required. Please log in to access your account information.',
    };
  }
  if (!allowedRoles.includes(role)) {
    return {
      error: `Access denied. This information is only available to ${allowedRoles.join(' or ')} accounts.`,
    };
  }
  return { userId, role };
}

const propertyLookupSchema = z
  .object({
    property_id: z.coerce.number().int().positive().optional(),
    title: z.string().trim().min(2).max(200).optional(),
  })
  .refine(d => d.property_id !== undefined || d.title !== undefined, {
    message: 'Provide either property_id or title.',
  });

/**
 * Fetch a single property joined with financials, funding, leasing, and media.
 * Uses only columns verified to exist in the live PostgreSQL schema.
 */
async function fetchJoinedProperty(db, { property_id, title }) {
  const baseSelect = `
    SELECT p.id, p.title, p.property_type, p.status, p.size_sqft, p.location,
           p.developer, p.building_age, p.total_floors, p.amenities, p.rera_id,
           p.description, p.created_at,
           pf.property_price, pf.transaction_costs, pf.total_investment_cost,
           pf.price_per_sqft, pf.gross_yield, pf.net_yield,
           pf.annual_appreciation, pf.predicted_roi,
           pfu.total_tokens, pfu.token_price, pfu.funded_amount,
           pfu.funding_percentage, pfu.investor_count, pfu.funding_closing_date,
           pfu.current_valuation, pfu.total_tokens_sold, pfu.total_tokens_remaining,
           pl.leasing_strategy, pl.occupancy_rate, pl.projected_annual_rent,
           pl.rental_payment_schedule, pl.total_rent_received, pl.total_rent_distributed,
           pl.property_manager, pl.property_manager_fee,
           pm.investment_tag
    FROM properties p
    LEFT JOIN property_financials pf ON p.id = pf.property_id
    LEFT JOIN property_funding pfu ON p.id = pfu.property_id
    LEFT JOIN property_leasing pl ON p.id = pl.property_id
    LEFT JOIN property_media pm ON p.id = pm.property_id
  `;

  if (property_id !== undefined) {
    const res = await db.query(`${baseSelect} WHERE p.id = $1`, [property_id]);
    return res.rows[0] || null;
  }
  const res = await db.query(
    `${baseSelect} WHERE LOWER(p.title) LIKE LOWER($1) ORDER BY p.id ASC LIMIT 2`,
    [`%${title}%`]
  );
  if (res.rows.length === 0) return null;
  if (res.rows.length === 1) return res.rows[0];
  // Exact match wins if multiple partial matches exist
  const exact = res.rows.find(r => r.title && r.title.toLowerCase() === title.toLowerCase());
  return exact || { ambiguous: true, matches: res.rows.map(r => ({ id: r.id, title: r.title, location: r.location })) };
}

/**
 * Validate lookup args and resolve a single property row or return a structured error.
 */
async function resolveSingleProperty(args, context) {
  const dbErr = requireDb(context);
  if (dbErr) return { errorResponse: dbErr };

  const parsed = propertyLookupSchema.safeParse(args || {});
  if (!parsed.success) {
    return { errorResponse: { ok: false, error: `Invalid arguments — ${formatZodIssues(parsed.error)}` } };
  }

  const row = await fetchJoinedProperty(context.db, parsed.data);
  if (!row) {
    return {
      errorResponse: {
        ok: true,
        data: {
          found: false,
          message: 'No matching property was found in the OWNLY database.',
        },
      },
    };
  }
  if (row.ambiguous) {
    return {
      errorResponse: {
        ok: true,
        data: {
          found: false,
          ambiguous: true,
          matches: row.matches,
          message: 'Multiple properties match that title. Please specify property_id.',
        },
      },
    };
  }
  return { row };
}

module.exports = {
  VALID_ROLES,
  requireDb,
  toNum,
  roundTo,
  formatDateIso,
  formatZodIssues,
  requireAuthenticatedUser,
  propertyLookupSchema,
  fetchJoinedProperty,
  resolveSingleProperty,
};
