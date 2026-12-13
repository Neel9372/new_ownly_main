require('dotenv').config({ path: '../.env' });
const db = require('./db');

async function test() {
  const user_id = 56;
  const result = await db.query(
    `SELECT 
      i.id,
      i.tokens_owned,
      i.invested_amount,
      p.title,
      pf.token_price,
      pf.total_tokens,
      pfi.gross_yield,
      pfi.net_yield,
      ROUND(i.tokens_owned * pfi.net_yield / 100 * pf.token_price, 2) as estimated_annual_return
     FROM investments i
     JOIN properties p ON i.property_id = p.id
     LEFT JOIN property_funding pf ON p.id = pf.property_id
     LEFT JOIN property_financials pfi ON p.id = pfi.property_id
     WHERE i.user_id = $1`,
    [user_id]
  );
  console.log('Portfolio rows:', JSON.stringify(result.rows, null, 2));
  process.exit(0);
}

test().catch(err => {
  console.error(err);
  process.exit(1);
});
