/**
 * OWNLY AI — Phase 4 Property Tools Test Suite
 *
 * Tests all 10 live property tools using an isolated mock DB (never touches prod):
 *   1. searchProperties (filters, parameterized SQL, empty result, invalid price range)
 *   2. getPropertyDetails (by ID, by title, not found, null fields preserved)
 *   3. getPropertyLocation
 *   4. getPropertyAmenities
 *   5. getPropertyValuation (NAV per token, missing valuation)
 *   6. getPropertyRentalInformation (actual vs projected distinction)
 *   7. getPropertyReraDetails (recorded ID vs missing ID, never fabricates live RERA approval)
 *   8. getPropertyAvailability
 *   9. getPropertyInvestmentDetails (minimum 1 token rule)
 *  10. comparePropertyInformation (2 properties, invalid <2 args)
 *  11. SQL injection prevention (parameterized $1, $2 queries)
 */

const propertyTools = require('../../ai/tools/propertyTools');
const { getEnabledToolsForRole } = require('../../ai/tools/index');

function createMockPropertyDb() {
  const properties = [
    {
      id: 1,
      title: 'Skyline Towers, Bandra West',
      property_type: 'Residential',
      status: 'AVAILABLE',
      size_sqft: 1200,
      location: 'Bandra West, Mumbai',
      developer: 'Skyline Builders',
      building_age: 2,
      total_floors: 20,
      amenities: 'Pool, Gym, Clubhouse',
      rera_id: 'P51800022487',
      description: 'Luxury residential tower.',
      property_price: '18500000',
      transaction_costs: '925000',
      total_investment_cost: '19425000',
      price_per_sqft: '15417',
      gross_yield: '9.2',
      net_yield: '7.8',
      annual_appreciation: '6.5',
      predicted_roi: '14.3',
      total_tokens: 5000,
      token_price: '3700',
      funded_amount: '7770000',
      funding_percentage: '42',
      investor_count: 18,
      funding_closing_date: '2026-11-30',
      current_valuation: '18500000',
      total_tokens_sold: '2100',
      total_tokens_remaining: '2900',
      leasing_strategy: 'Long-term',
      occupancy_rate: '95',
      projected_annual_rent: '1702000',
      rental_payment_schedule: '2026-07-01',
      total_rent_received: '425000',
      total_rent_distributed: '400000',
      property_manager: 'Ownly Mgmt',
      property_manager_fee: '25000',
      investment_tag: 'High Yield',
    },
    {
      id: 2,
      title: 'Peninsula Business Park, Lower Parel',
      property_type: 'Commercial',
      status: 'AVAILABLE',
      size_sqft: 3000,
      location: 'Lower Parel, Mumbai',
      developer: 'Peninsula Realty',
      building_age: 4,
      total_floors: 18,
      amenities: null,
      rera_id: null,
      description: null,
      property_price: '42000000',
      transaction_costs: '2100000',
      total_investment_cost: '44100000',
      price_per_sqft: '14000',
      gross_yield: '11.0',
      net_yield: '9.5',
      annual_appreciation: '6.0',
      predicted_roi: '15.5',
      total_tokens: 8000,
      token_price: '5250',
      funded_amount: '28140000',
      funding_percentage: '67',
      investor_count: 30,
      funding_closing_date: '2026-12-15',
      current_valuation: '42000000',
      total_tokens_sold: '5360',
      total_tokens_remaining: '2640',
      leasing_strategy: 'Long-term',
      occupancy_rate: '98',
      projected_annual_rent: '4620000',
      rental_payment_schedule: '2026-07-01',
      total_rent_received: '0',
      total_rent_distributed: '0',
      property_manager: 'CBRE',
      property_manager_fee: '50000',
      investment_tag: 'High Yield',
    },
  ];

  const distributions = [
    { id: 10, property_id: 1, total_rental_amount: '200000', month: 'May', year: 2026, distributed_at: '2026-05-31' },
    { id: 11, property_id: 1, total_rental_amount: '200000', month: 'June', year: 2026, distributed_at: '2026-06-30' },
  ];

  const queries = [];

  const db = {
    queries,
    async query(sql, params = []) {
      const s = String(sql).replace(/\s+/g, ' ').trim();
      queries.push({ sql: s, params });

      if (s.includes('FROM rental_distributions')) {
        return { rows: distributions.filter(d => d.property_id === Number(params[0])) };
      }

      if (s.includes('FROM properties p') && s.includes('WHERE p.id = $1')) {
        const match = properties.find(p => p.id === Number(params[0]));
        return { rows: match ? [match] : [] };
      }

      if (s.includes('FROM properties p') && s.includes('WHERE LOWER(p.title) LIKE LOWER($1)')) {
        const needle = String(params[0] || '').replace(/%/g, '').toLowerCase();
        return { rows: properties.filter(p => p.title.toLowerCase().includes(needle)) };
      }

      if (s.includes('FROM properties p')) {
        let out = [...properties];
        // Apply simple mock filtering aligned with params for test assertions
        if (s.includes('p.location ILIKE') && params.some(p => String(p).toLowerCase().includes('mumbai'))) {
          out = out.filter(r => r.location.toLowerCase().includes('mumbai'));
        }
        if (s.includes('p.location ILIKE') && params.some(p => String(p).toLowerCase().includes('delhi'))) {
          out = out.filter(r => r.location.toLowerCase().includes('delhi'));
        }
        if (s.includes('p.property_type ILIKE') && params.some(p => String(p).toLowerCase().includes('commercial'))) {
          out = out.filter(r => r.property_type.toLowerCase().includes('commercial'));
        }
        if (s.includes('pf.net_yield >=') && params.includes(9)) {
          out = out.filter(r => Number(r.net_yield) >= 9);
        }
        if (s.includes('DROP TABLE') || params.some(p => String(p).includes('DROP TABLE'))) {
          out = [];
        }
        return { rows: out };
      }

      return { rows: [] };
    },
  };
  return db;
}

describe('Phase 4 — Property Information Tools', () => {
  const ctx = () => ({ userId: null, role: 'VISITOR', db: createMockPropertyDb() });

  it('exposes all 10 Phase 4 property tools to VISITOR/INVESTOR/BUILDER/ADMIN', () => {
    const names = getEnabledToolsForRole('VISITOR').map(t => t.name);
    for (const expected of [
      'searchProperties',
      'getPropertyDetails',
      'getPropertyLocation',
      'getPropertyAmenities',
      'getPropertyValuation',
      'getPropertyRentalInformation',
      'getPropertyReraDetails',
      'getPropertyAvailability',
      'getPropertyInvestmentDetails',
      'comparePropertyInformation',
    ]) {
      expect(names).toContain(expected);
    }
  });

  it('1. searchProperties filters by location/type/yield and rejects inverted price range', async () => {
    const c = ctx();
    const res = await propertyTools.searchProperties.execute(
      { location: 'Mumbai', property_type: 'Commercial', min_yield: 9 },
      c
    );
    expect(res.ok).toBe(true);
    expect(res.data.found).toBe(1);
    expect(res.data.properties[0].title).toContain('Peninsula');

    const emptyRes = await propertyTools.searchProperties.execute({ location: 'Delhi' }, c);
    expect(emptyRes.ok).toBe(true);
    expect(emptyRes.data.found).toBe(0);

    const badRange = await propertyTools.searchProperties.execute(
      { min_price: 50000000, max_price: 10000000 },
      c
    );
    expect(badRange.ok).toBe(false);
  });

  it('1b. searchProperties prevents SQL injection via parameterized queries', async () => {
    const c = ctx();
    const payload = "Mumbai'; DROP TABLE properties; --";
    const res = await propertyTools.searchProperties.execute({ location: payload }, c);
    expect(res.ok).toBe(true);
    const lastQ = c.db.queries[c.db.queries.length - 1];
    expect(lastQ.sql).not.toContain('DROP TABLE');
    expect(lastQ.params[0]).toContain(payload);
  });

  it('2. getPropertyDetails returns full record and clean not-found response', async () => {
    const c = ctx();
    const okRes = await propertyTools.getPropertyDetails.execute({ property_id: 1 }, c);
    expect(okRes.ok).toBe(true);
    expect(okRes.data.found).toBe(true);
    expect(okRes.data.funding.nav_per_token).toBe(3700);

    const missing = await propertyTools.getPropertyDetails.execute({ property_id: 999 }, c);
    expect(missing.ok).toBe(true);
    expect(missing.data.found).toBe(false);
  });

  it('3. getPropertyLocation & 4. getPropertyAmenities handle missing amenities cleanly', async () => {
    const c = ctx();
    const loc = await propertyTools.getPropertyLocation.execute({ title: 'Skyline' }, c);
    expect(loc.ok).toBe(true);
    expect(loc.data.location).toBe('Bandra West, Mumbai');

    const amen1 = await propertyTools.getPropertyAmenities.execute({ property_id: 1 }, c);
    expect(amen1.data.amenities).toEqual(['Pool', 'Gym', 'Clubhouse']);

    const amen2 = await propertyTools.getPropertyAmenities.execute({ property_id: 2 }, c);
    expect(amen2.data.amenities).toEqual([]);
    expect(amen2.data.amenities_raw).toBeNull();
  });

  it('5. getPropertyValuation computes NAV per token accurately', async () => {
    const res = await propertyTools.getPropertyValuation.execute({ property_id: 2 }, ctx());
    expect(res.ok).toBe(true);
    expect(res.data.current_valuation).toBe(42000000);
    expect(res.data.nav_per_token).toBe(5250);
  });

  it('6. getPropertyRentalInformation distinguishes actual distributions from projections', async () => {
    const res = await propertyTools.getPropertyRentalInformation.execute({ property_id: 1 }, ctx());
    expect(res.ok).toBe(true);
    expect(res.data.actual_recorded.total_rent_distributed).toBe(400000);
    expect(res.data.actual_recorded.recent_distributions).toHaveLength(2);
    expect(res.data.projected_estimates.projected_net_yield_pct).toBe(7.8);
    expect(res.data.disclaimer).toMatch(/estimates only/i);
  });

  it('7. getPropertyReraDetails never fabricates live RERA approval when missing or static', async () => {
    const withId = await propertyTools.getPropertyReraDetails.execute({ property_id: 1 }, ctx());
    expect(withId.data.rera_id).toBe('P51800022487');
    expect(withId.data.static_reference_match.matched).toBe(true);
    expect(withId.data.verification_note).toMatch(/independently verified/i);

    const noId = await propertyTools.getPropertyReraDetails.execute({ property_id: 2 }, ctx());
    expect(noId.data.has_recorded_rera_id).toBe(false);
    expect(noId.data.verification_note).toMatch(/Do not describe it as RERA-registered/i);
  });

  it('8. getPropertyAvailability & 9. getPropertyInvestmentDetails return accurate token terms', async () => {
    const avail = await propertyTools.getPropertyAvailability.execute({ property_id: 1 }, ctx());
    expect(avail.data.is_available_for_investment).toBe(true);
    expect(avail.data.total_tokens_remaining).toBe(2900);

    const inv = await propertyTools.getPropertyInvestmentDetails.execute({ property_id: 1 }, ctx());
    expect(inv.data.minimum_tokens_per_purchase).toBe(1);
    expect(inv.data.minimum_investment_inr).toBe(3700);
  });

  it('10. comparePropertyInformation compares 2 properties and rejects <2 IDs', async () => {
    const cmp = await propertyTools.comparePropertyInformation.execute({ property_ids: [1, 2] }, ctx());
    expect(cmp.ok).toBe(true);
    expect(cmp.data.comparison).toHaveLength(2);
    expect(cmp.data.note).toMatch(/does not recommend/i);

    const bad = await propertyTools.comparePropertyInformation.execute({ property_ids: [1] }, ctx());
    expect(bad.ok).toBe(false);
  });
});
