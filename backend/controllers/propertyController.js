const db = require("../db");
const { createPropertyOnChain } = require("../service/blockchainService");
const { searchReraProperties } = require("../service/reraService");

// Add new property (Admin only)
exports.addProperty = async (req, res) => {
  const client = await db.connect();

  try {
    await client.query("BEGIN");

    const {
      // Core
      title, property_type, status, size_sqft,
      location, developer, building_age, total_floors, amenities,
      // Financials
      property_price, transaction_costs, total_investment_cost,
      price_per_sqft, gross_yield, net_yield, annual_appreciation,
      // Funding
      total_tokens, token_price, funding_closing_date, current_valuation,
      // Leasing
      leasing_strategy, occupancy_rate, projected_annual_rent, rental_payment_schedule,
      // Media
      image_url, document_url, investment_tag
    } = req.body;

    // 1. Insert core property
    const propertyResult = await client.query(
      `INSERT INTO properties 
        (title, property_type, status, size_sqft, location, developer, building_age, total_floors, amenities)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       RETURNING *`,
      [title, property_type || 'Residential', status || 'AVAILABLE', size_sqft || null, location || null, developer || null, building_age || null, total_floors || null, amenities || null]
    );

    const property_id = propertyResult.rows[0].id;

    // 2. Insert financials
    await client.query(
      `INSERT INTO property_financials
        (property_id, property_price, transaction_costs, total_investment_cost, price_per_sqft, gross_yield, net_yield, annual_appreciation)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [property_id, property_price || null, transaction_costs || null, total_investment_cost || null, price_per_sqft || null, gross_yield || null, net_yield || null, annual_appreciation || null]
    );

    // 3. Insert funding
    await client.query(
      `INSERT INTO property_funding
        (property_id, total_tokens, token_price, funding_closing_date, current_valuation, total_tokens_remaining)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [property_id, total_tokens || null, token_price || null, funding_closing_date || null, current_valuation || null, total_tokens || null]
    );

    // 4. Insert leasing
    await client.query(
      `INSERT INTO property_leasing
        (property_id, leasing_strategy, occupancy_rate, projected_annual_rent, rental_payment_schedule)
       VALUES ($1,$2,$3,$4,$5)`,
      [property_id, leasing_strategy || null, occupancy_rate || null, projected_annual_rent || null, rental_payment_schedule || null]
    );

    // 5. Insert media
    await client.query(
      `INSERT INTO property_media
        (property_id, image_url, document_url, investment_tag)
       VALUES ($1,$2,$3,$4)`,
      [property_id, image_url || null, document_url || null, investment_tag || null]
    );

    await client.query("COMMIT");

    // 6. Create property on blockchain (non-blocking — DB is already saved)
    const tokenSymbol = "OWN" + property_id; // e.g. OWN1, OWN2
    const chainResult = await createPropertyOnChain(
      title,
      location || "India",
      property_id,
      total_investment_cost || property_price,
      total_tokens,
      tokenSymbol
    );

    // 7. Save on-chain IDs back to DB so other operations can reference them
    if (chainResult.success && chainResult.onChainPropertyId) {
      await db.query(
        `UPDATE properties SET on_chain_property_id = $1, token_address = $2 WHERE id = $3`,
        [chainResult.onChainPropertyId, chainResult.tokenAddress, property_id]
      );
    }

    res.json({
      message: "Property added successfully",
      property_id,
      blockchain: chainResult,
    });

  } catch (err) {
    await client.query("ROLLBACK");
    console.error(err);
    res.status(500).json({ error: "Failed to add property" });
  } finally {
    client.release();
  }
};

// Get all properties
exports.getAllProperties = async (req, res) => {
  try {
    const result = await db.query(
      `SELECT p.*, 
              pf.property_price, pf.gross_yield, pf.net_yield,
              pfund.total_tokens, pfund.token_price, pfund.funding_percentage,
              COALESCE(pfund.current_valuation, pf.property_price, pfund.token_price * pfund.total_tokens) as current_valuation,
              COALESCE(pfund.current_nav, ROUND(COALESCE(pfund.current_valuation, pf.property_price, pfund.token_price * pfund.total_tokens) / NULLIF(pfund.total_tokens, 0), 2), pfund.token_price, 0) as current_nav,
              pfund.last_valuation_date,
              pm.image_url, pm.investment_tag
       FROM properties p
       LEFT JOIN property_financials pf ON p.id = pf.property_id
       LEFT JOIN property_funding pfund ON p.id = pfund.property_id
       LEFT JOIN property_media pm ON p.id = pm.property_id`
    );

    res.json({ properties: result.rows });

  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to fetch properties" });
  }
};

// Get single property
exports.getPropertyById = async (req, res) => {
  try {
    const { id } = req.params;

    const property = await db.query(`SELECT * FROM properties WHERE id = $1`, [id]);
    const financials = await db.query(`SELECT * FROM property_financials WHERE property_id = $1`, [id]);
    const funding = await db.query(`SELECT * FROM property_funding WHERE property_id = $1`, [id]);
    const leasing = await db.query(`SELECT * FROM property_leasing WHERE property_id = $1`, [id]);
    const media = await db.query(`SELECT * FROM property_media WHERE property_id = $1`, [id]);

    if (property.rows.length === 0) {
      return res.status(404).json({ error: "Property not found" });
    }

    const prop = property.rows[0];
    let updates = [];
    if (prop.builder_project_id) {
      const updatesResult = await db.query(
        `SELECT * FROM project_updates WHERE project_id = $1 ORDER BY created_at DESC`,
        [prop.builder_project_id]
      );
      updates = updatesResult.rows;
    }

    res.json({
      property: prop,
      financials: financials.rows[0],
      funding: funding.rows[0],
      leasing: leasing.rows[0],
      media: media.rows[0],
      updates: updates,
    });

  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to fetch property" });
  }
};

// DELETE PROPERTY (Admin)
exports.deleteProperty = async (req, res) => {
  try {
    const { id } = req.params;
    await db.query(`DELETE FROM properties WHERE id = $1`, [id]);
    res.json({ message: "Property deleted successfully" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to delete property" });
  }
};

// SEARCH RERA PROPERTIES (Admin only)
exports.searchReraProperties = async (req, res) => {
  try {
    const searchQuery = req.query.query || req.query.q || "";
    const results = searchReraProperties(searchQuery);
    res.json({ count: results.length, rera_properties: results });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to fetch RERA properties" });
  }
};

// UPDATE PROPERTY VALUATION (Admin only)
exports.updatePropertyValuation = async (req, res) => {
  const propertyId = parseInt(req.params.id, 10);
  if (!propertyId || isNaN(propertyId) || propertyId <= 0) {
    return res.status(400).json({ error: "Invalid property ID" });
  }

  // Ensure role is ADMIN (defense in depth)
  if (!req.user || req.user.role !== "ADMIN") {
    return res.status(403).json({ error: "Admin access only" });
  }

  const { current_valuation, notes, source } = req.body;
  const valuationNum = parseFloat(current_valuation);

  if (current_valuation === undefined || current_valuation === null || isNaN(valuationNum) || valuationNum <= 0) {
    return res.status(400).json({
      error: "Invalid property valuation. Valuation must be a positive number greater than zero."
    });
  }

  const client = await db.connect();

  try {
    await client.query("BEGIN");

    // 1. Lock property & funding row for update to prevent concurrent race conditions
    const fundingCheck = await client.query(
      `SELECT pf.*, p.title, p.status, p.on_chain_property_id
       FROM property_funding pf
       JOIN properties p ON pf.property_id = p.id
       WHERE pf.property_id = $1
       FOR UPDATE`,
      [propertyId]
    );

    if (fundingCheck.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Property funding record not found" });
    }

    const funding = fundingCheck.rows[0];
    const totalTokens = parseInt(funding.total_tokens, 10);

    if (!totalTokens || totalTokens <= 0) {
      await client.query("ROLLBACK");
      return res.status(400).json({
        error: "Property total_tokens must be greater than zero to compute NAV per token"
      });
    }

    // 2. Calculate previous and new NAV
    const prevValuation = parseFloat(funding.current_valuation) || (parseFloat(funding.token_price) * totalTokens);
    const prevNav = parseFloat(funding.current_nav) || parseFloat((prevValuation / totalTokens).toFixed(2));
    
    // NAV per token = Current valuation / Total tokens issued
    const newNav = parseFloat((valuationNum / totalTokens).toFixed(2));

    // 3. Update property_funding with new valuation & NAV
    await client.query(
      `UPDATE property_funding
       SET current_valuation = $1,
           current_nav = $2,
           last_valuation_date = CURRENT_TIMESTAMP
       WHERE property_id = $3`,
      [valuationNum, newNav, propertyId]
    );

    // 4. Update property_financials property_price to maintain data consistency
    await client.query(
      `UPDATE property_financials
       SET property_price = $1,
           total_investment_cost = $1 + COALESCE(transaction_costs, 0)
       WHERE property_id = $2`,
      [valuationNum, propertyId]
    );

    // 5. Record valuation history
    const historyResult = await client.query(
      `INSERT INTO property_valuation_history
        (property_id, previous_valuation, new_valuation, previous_nav, new_nav, source, admin_id, notes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [
        propertyId,
        prevValuation,
        valuationNum,
        prevNav,
        newNav,
        source || 'MANUAL_ADMIN',
        req.user.id,
        notes || null
      ]
    );

    // 6. Inspect affected investors
    const affected = await client.query(
      `SELECT 
        COUNT(DISTINCT user_id) as affected_investors,
        COALESCE(SUM(tokens_owned), 0) as total_tokens_held,
        COALESCE(SUM(invested_amount), 0) as total_invested_amount
       FROM investments
       WHERE property_id = $1`,
      [propertyId]
    );

    await client.query("COMMIT");

    const appreciationPct = prevValuation > 0
      ? parseFloat((((valuationNum - prevValuation) / prevValuation) * 100).toFixed(2))
      : 0;

    res.json({
      message: "Property valuation updated successfully",
      valuation: {
        property_id: propertyId,
        title: funding.title,
        previous_valuation: prevValuation,
        current_valuation: valuationNum,
        previous_nav: prevNav,
        current_nav: newNav,
        total_tokens: totalTokens,
        price_appreciation_pct: appreciationPct,
        affected_investors: parseInt(affected.rows[0].affected_investors, 10) || 0,
        total_tokens_held: parseInt(affected.rows[0].total_tokens_held, 10) || 0,
        history_id: historyResult.rows[0].id,
        updated_at: historyResult.rows[0].created_at
      }
    });

  } catch (err) {
    await client.query("ROLLBACK");
    console.error("Valuation update error:", err);
    res.status(500).json({ error: "Failed to update property valuation" });
  } finally {
    client.release();
  }
};

// GET PROPERTY VALUATION HISTORY
exports.getPropertyValuationHistory = async (req, res) => {
  try {
    const propertyId = parseInt(req.params.id, 10);
    if (!propertyId || isNaN(propertyId)) {
      return res.status(400).json({ error: "Invalid property ID" });
    }

    const result = await db.query(
      `SELECT 
        vh.*,
        u.fname as admin_fname,
        u.lname as admin_lname,
        u.email as admin_email
       FROM property_valuation_history vh
       LEFT JOIN users u ON vh.admin_id = u.id
       WHERE vh.property_id = $1
       ORDER BY vh.created_at DESC`,
      [propertyId]
    );

    res.json({
      property_id: propertyId,
      history: result.rows
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to fetch valuation history" });
  }
};