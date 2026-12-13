const db = require("../db");

// Investor buys tokens
exports.investInProperty = async (req, res) => {
  const client = await db.connect();

  try {
    await client.query("BEGIN");

    const user_id = req.user.id;
    const { property_id, tokens_to_buy, transaction_hash } = req.body;

    // Validate inputs
if (!property_id || !tokens_to_buy || !transaction_hash) {
  return res.status(400).json({ error: "property_id, tokens_to_buy and transaction_hash are required" });
}
if (!Number.isInteger(tokens_to_buy) || tokens_to_buy <= 0) {
  return res.status(400).json({ error: "tokens_to_buy must be a positive whole number" });
}

    // 1. Check user KYC is verified
    const userCheck = await client.query(
      `SELECT kyc_status, wallet_status FROM users WHERE id = $1`,
      [user_id]
    );

    if (userCheck.rows[0].kyc_status !== "VERIFIED") {
      return res.status(403).json({ 
        error: "Your KYC must be verified before investing" 
      });
    }

    if (userCheck.rows[0].wallet_status !== "CONNECTED") {
      return res.status(403).json({ 
        error: "Please connect your wallet before investing" 
      });
    }

    // 2. Get property funding details
    const fundingCheck = await client.query(
      `SELECT pf.*, p.status, p.title
       FROM property_funding pf
       JOIN properties p ON pf.property_id = p.id
       WHERE pf.property_id = $1`,
      [property_id]
    );

    if (fundingCheck.rows.length === 0) {
      return res.status(404).json({ error: "Property not found" });
    }

    const funding = fundingCheck.rows[0];

    // 3. Check property is available
    if (funding.status !== "AVAILABLE") {
      return res.status(400).json({ 
        error: `Property is not available for investment. Status: ${funding.status}` 
      });
    }

    // 4. Check enough tokens remaining
    if (tokens_to_buy > funding.total_tokens_remaining) {
      return res.status(400).json({ 
        error: `Not enough tokens available. Only ${funding.total_tokens_remaining} tokens remaining` 
      });
    }

    // 5. Calculate investment amount
    const invested_amount = tokens_to_buy * funding.token_price;

    // 6. Check if user already invested in this property
    const existingInvestment = await client.query(
      `SELECT id, tokens_owned FROM investments 
       WHERE user_id = $1 AND property_id = $2`,
      [user_id, property_id]
    );

    if (existingInvestment.rows.length > 0) {
      // Update existing investment
      await client.query(
        `UPDATE investments 
         SET tokens_owned = tokens_owned + $1,
             invested_amount = invested_amount + $2,
             transaction_hash = $3
         WHERE user_id = $4 AND property_id = $5`,
        [tokens_to_buy, invested_amount, transaction_hash, user_id, property_id]
      );
    } else {
      // Create new investment
      await client.query(
        `INSERT INTO investments 
          (user_id, property_id, tokens_owned, invested_amount, transaction_hash)
         VALUES ($1, $2, $3, $4, $5)`,
        [user_id, property_id, tokens_to_buy, invested_amount, transaction_hash]
      );
    }

    // 7. Update property funding stats
    const newFundedAmount = parseFloat(funding.funded_amount) + invested_amount;
    const newTokensSold = parseFloat(funding.total_tokens_sold) + tokens_to_buy;
    const newTokensRemaining = parseFloat(funding.total_tokens_remaining) - tokens_to_buy;
    const newFundingPercentage = (newTokensSold / funding.total_tokens) * 100;
    
    await client.query(
      `UPDATE property_funding
       SET funded_amount = $1,
           total_tokens_sold = $2,
           total_tokens_remaining = $3,
           funding_percentage = $4,
           investor_count = (
             SELECT COUNT(DISTINCT user_id) 
             FROM investments 
             WHERE property_id = $5
           )
       WHERE property_id = $5`,
      [newFundedAmount, newTokensSold, newTokensRemaining, newFundingPercentage, property_id]
    );

    // 8. If fully funded update property status
    if (newTokensRemaining <= 0) {
      await client.query(
        `UPDATE properties SET status = 'FUNDED' WHERE id = $1`,
        [property_id]
      );
    }

    // 9. Record transaction
    await client.query(
      `INSERT INTO transactions 
        (user_id, property_id, amount, type, transaction_hash, status)
       VALUES ($1, $2, $3, 'INVEST', $4, 'SUCCESS')`,
      [user_id, property_id, invested_amount, transaction_hash]
    );

    await client.query("COMMIT");

    res.json({
      message: "Investment successful!",
      investment: {
        property_id,
        tokens_bought: tokens_to_buy,
        amount_invested: invested_amount,
        token_price: funding.token_price,
        ownership_percentage: ((tokens_to_buy / funding.total_tokens) * 100).toFixed(4),
        transaction_hash,
      }
    });

  } catch (err) {
    await client.query("ROLLBACK");
    console.error(err);
    res.status(500).json({ error: "Investment failed" });
  } finally {
    client.release();
  }
};

// Get investor portfolio
exports.getMyPortfolio = async (req, res) => {
  try {
    const user_id = req.user.id;

    const result = await db.query(
      `SELECT 
        i.id,
        i.user_id,
        i.property_id,
        i.tokens_owned,
        i.invested_amount,
        i.transaction_hash,
        i.created_at,
        p.title,
        p.location,
        p.property_type,
        p.status as property_status,
        pf.token_price,
        pf.total_tokens,
        pf.funding_percentage,
        COALESCE(pf.current_valuation, pf.token_price * pf.total_tokens) as current_valuation,
        COALESCE(
          pf.current_nav,
          CASE 
            WHEN pf.total_tokens > 0 AND pf.current_valuation IS NOT NULL 
            THEN ROUND(pf.current_valuation / pf.total_tokens, 2)
            ELSE pf.token_price 
          END,
          0
        ) as current_nav,
        ROUND(
          i.tokens_owned * COALESCE(
            pf.current_nav,
            CASE 
              WHEN pf.total_tokens > 0 AND pf.current_valuation IS NOT NULL 
              THEN pf.current_valuation / pf.total_tokens
              ELSE pf.token_price 
            END,
            0
          ),
          2
        ) as current_value,
        ROUND(
          (i.tokens_owned * COALESCE(
            pf.current_nav,
            CASE 
              WHEN pf.total_tokens > 0 AND pf.current_valuation IS NOT NULL 
              THEN pf.current_valuation / pf.total_tokens
              ELSE pf.token_price 
            END,
            0
          )) - i.invested_amount,
          2
        ) as unrealized_pl,
        CASE 
          WHEN i.invested_amount > 0 THEN 
            ROUND(
              (((i.tokens_owned * COALESCE(
                pf.current_nav,
                CASE 
                  WHEN pf.total_tokens > 0 AND pf.current_valuation IS NOT NULL 
                  THEN pf.current_valuation / pf.total_tokens
                  ELSE pf.token_price 
                END,
                0
              )) - i.invested_amount) / i.invested_amount) * 100,
              2
            )
          ELSE 0 
        END as return_percentage,
        pfi.gross_yield,
        pfi.net_yield,
        pfi.predicted_roi,
        pm.image_url,
        ROUND((i.tokens_owned::NUMERIC / NULLIF(pf.total_tokens, 0)) * 100, 4) as ownership_percentage,
        ROUND(
          i.tokens_owned * COALESCE(pfi.net_yield, 0) / 100 * COALESCE(
            pf.current_nav,
            pf.token_price,
            0
          ),
          2
        ) as estimated_annual_return
       FROM investments i
       JOIN properties p ON i.property_id = p.id
       LEFT JOIN property_funding pf ON p.id = pf.property_id
       LEFT JOIN property_financials pfi ON p.id = pfi.property_id
       LEFT JOIN property_media pm ON p.id = pm.property_id
       WHERE i.user_id = $1
       ORDER BY i.created_at DESC`,
      [user_id]
    );

    // Calculate totals with safe numeric parsing
    let totalInvested = 0;
    let totalCurrentValue = 0;
    let totalTokens = 0;
    let totalYieldYr = 0;
    let validYieldWeightSum = 0;
    let validInvestedForYield = 0;
    let validYieldSum = 0;
    let validYieldCount = 0;

    const portfolio = result.rows.map(inv => {
      const tokensOwned = parseInt(inv.tokens_owned, 10) || 0;
      const investedAmount = parseFloat(inv.invested_amount) || 0;
      const currentNav = parseFloat(inv.current_nav) || 0;
      const currentValue = parseFloat(inv.current_value) || 0;
      const unrealizedPl = parseFloat(inv.unrealized_pl) || 0;
      const returnPercentage = parseFloat(inv.return_percentage) || 0;
      const grossYield = (inv.gross_yield !== null && inv.gross_yield !== undefined && !isNaN(parseFloat(inv.gross_yield)))
        ? parseFloat(inv.gross_yield)
        : null;
      const netYield = (inv.net_yield !== null && inv.net_yield !== undefined && !isNaN(parseFloat(inv.net_yield)))
        ? parseFloat(inv.net_yield)
        : null;
      const estimatedAnnualReturn = parseFloat(inv.estimated_annual_return) || 0;

      totalInvested += investedAmount;
      totalCurrentValue += currentValue;
      totalTokens += tokensOwned;
      totalYieldYr += estimatedAnnualReturn;

      if (grossYield !== null) {
        validYieldSum += grossYield;
        validYieldCount += 1;
        if (investedAmount > 0) {
          validYieldWeightSum += grossYield * investedAmount;
          validInvestedForYield += investedAmount;
        }
      }

      return {
        ...inv,
        tokens_owned: tokensOwned,
        invested_amount: investedAmount,
        token_price: parseFloat(inv.token_price) || 0,
        current_valuation: parseFloat(inv.current_valuation) || 0,
        current_nav: currentNav,
        current_value: currentValue,
        unrealized_pl: unrealizedPl,
        return_percentage: returnPercentage,
        gross_yield: grossYield,
        net_yield: netYield,
        estimated_annual_return: estimatedAnnualReturn,
        ownership_percentage: parseFloat(inv.ownership_percentage) || 0,
      };
    });

    totalInvested = parseFloat(totalInvested.toFixed(2));
    totalCurrentValue = parseFloat(totalCurrentValue.toFixed(2));
    const totalPl = parseFloat((totalCurrentValue - totalInvested).toFixed(2));
    const totalReturnPercentage = totalInvested > 0
      ? parseFloat(((totalPl / totalInvested) * 100).toFixed(2))
      : 0;

    const averageYield = validYieldCount > 0
      ? parseFloat((validYieldSum / validYieldCount).toFixed(2))
      : null;

    const weightedYield = validInvestedForYield > 0
      ? parseFloat((validYieldWeightSum / validInvestedForYield).toFixed(2))
      : averageYield;

    res.json({
      portfolio,
      summary: {
        total_invested: totalInvested,
        total_current_value: totalCurrentValue,
        total_tokens_owned: totalTokens,
        total_properties: portfolio.length,
        total_pl: totalPl,
        total_return_percentage: totalReturnPercentage,
        average_yield: averageYield,
        weighted_yield: weightedYield,
        total_yield_yr: parseFloat(totalYieldYr.toFixed(2)),
      }
    });

  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to fetch portfolio" });
  }
};

// Get my transactions
exports.getMyTransactions = async (req, res) => {
  try {
    const user_id = req.user.id;

    const result = await db.query(
      `SELECT 
        t.*,
        p.title as property_title,
        p.location
       FROM transactions t
       LEFT JOIN properties p ON t.property_id = p.id
       WHERE t.user_id = $1
       ORDER BY t.created_at DESC`,
      [user_id]
    );

    res.json({ transactions: result.rows });

  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to fetch transactions" });
  }
};

// Get single property investments (admin view)
exports.getPropertyInvestments = async (req, res) => {
  try {
    const { property_id } = req.params;

    const result = await db.query(
      `SELECT 
        i.*,
        u.fname, u.lname, u.email,
        u.wallet_address,
        ROUND((i.tokens_owned::NUMERIC / pf.total_tokens) * 100, 4) as ownership_percentage
       FROM investments i
       JOIN users u ON i.user_id = u.id
       JOIN property_funding pf ON i.property_id = pf.property_id
       WHERE i.property_id = $1
       ORDER BY i.tokens_owned DESC`,
      [property_id]
    );

    res.json({ investments: result.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to fetch property investments" });
  }
};

// GET ALL INVESTMENTS (Admin)
exports.getAllInvestments = async (req, res) => {
  try {
    const result = await db.query(
      `SELECT 
        i.*,
        u.fname, u.lname, u.email,
        p.title as property_title
       FROM investments i
       JOIN users u ON i.user_id = u.id
       JOIN properties p ON i.property_id = p.id
       ORDER BY i.created_at DESC`
    );
    res.json({ investments: result.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to fetch all investments" });
  }
};