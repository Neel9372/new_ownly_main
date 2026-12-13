/**
 * OWNLY — Seed 3 Demo Properties & Deploy On-Chain (0.001 MATIC / token)
 *
 * Run: node seed-demo-properties.js
 */
require("dotenv").config({ path: require("path").resolve(__dirname, "../.env") });
const db = require("./db");
const { createPropertyOnChain } = require("./service/blockchainService");

const DEMO_PROPERTIES = [
  {
    title: "Lodha World Crest",
    property_type: "Residential",
    status: "AVAILABLE",
    size_sqft: 2450,
    location: "Worli, Mumbai",
    developer: "Lodha Group",
    building_age: 3,
    total_floors: 42,
    amenities: "Infinity Pool, Sky Lounge, Concierge, EV Charging, Gym",
    property_price: 15000000,
    transaction_costs: 450000,
    total_investment_cost: 15450000,
    price_per_sqft: 6122,
    gross_yield: 8.6,
    net_yield: 7.4,
    annual_appreciation: 6.2,
    total_tokens: 10000,
    token_price: 1500,
    funding_closing_date: "2027-06-30",
    current_valuation: 15000000,
    leasing_strategy: "Long-Term Corporate Lease",
    occupancy_rate: 96.0,
    projected_annual_rent: 1290000,
    rental_payment_schedule: "2027-01-15",
    image_url: "https://images.unsplash.com/photo-1545324418-cc1a3fa10c00?w=800&q=80",
    investment_tag: "PRIME RESIDENTIAL",
  },
  {
    title: "Prestige Tech Park",
    property_type: "Commercial",
    status: "AVAILABLE",
    size_sqft: 4200,
    location: "Outer Ring Road, Bengaluru",
    developer: "Prestige Group",
    building_age: 2,
    total_floors: 18,
    amenities: "Grade-A Office, 24/7 Power Backup, Cafeteria, Metro Access",
    property_price: 24000000,
    transaction_costs: 720000,
    total_investment_cost: 24720000,
    price_per_sqft: 5714,
    gross_yield: 9.8,
    net_yield: 8.5,
    annual_appreciation: 5.8,
    total_tokens: 12000,
    token_price: 2000,
    funding_closing_date: "2027-08-31",
    current_valuation: 24000000,
    leasing_strategy: "MNC Tech Tenant (5-Yr Lock-in)",
    occupancy_rate: 98.5,
    projected_annual_rent: 2352000,
    rental_payment_schedule: "2027-01-15",
    image_url: "https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?w=800&q=80",
    investment_tag: "HIGH YIELD COMMERCIAL",
  },
  {
    title: "DLF Cyber Greens",
    property_type: "Commercial",
    status: "AVAILABLE",
    size_sqft: 3100,
    location: "DLF Phase 3, Gurugram",
    developer: "DLF Limited",
    building_age: 4,
    total_floors: 22,
    amenities: "LEED Gold Certified, Food Court, Multi-level Parking, Security",
    property_price: 12000000,
    transaction_costs: 360000,
    total_investment_cost: 12360000,
    price_per_sqft: 3871,
    gross_yield: 9.2,
    net_yield: 8.0,
    annual_appreciation: 5.5,
    total_tokens: 10000,
    token_price: 1200,
    funding_closing_date: "2027-07-31",
    current_valuation: 12000000,
    leasing_strategy: "Co-Working & Enterprise Lease",
    occupancy_rate: 94.0,
    projected_annual_rent: 1104000,
    rental_payment_schedule: "2027-01-15",
    image_url: "https://images.unsplash.com/photo-1567684014761-b65e2e59b9eb?w=800&q=80",
    investment_tag: "NCR COMMERCIAL",
  },
];

async function seedDemoProperties() {
  for (const prop of DEMO_PROPERTIES) {
    const existing = await db.query(
      `SELECT id, on_chain_property_id FROM properties WHERE title = $1`,
      [prop.title]
    );

    let propertyId;
    if (existing.rows.length > 0) {
      if (existing.rows[0].on_chain_property_id) {
        console.log(`⏭️  Skipping "${prop.title}" (already deployed, id=${existing.rows[0].id}, onChainId=${existing.rows[0].on_chain_property_id})`);
        continue;
      }
      propertyId = existing.rows[0].id;
      console.log(`🔄 Found "${prop.title}" in DB without onChainId (id=${propertyId}), deploying on-chain...`);
    } else {
      const client = await db.connect();
      try {
        await client.query("BEGIN");

        const res = await client.query(
          `INSERT INTO properties
            (title, property_type, status, size_sqft, location, developer, building_age, total_floors, amenities)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
           RETURNING id`,
          [
            prop.title,
            prop.property_type,
            prop.status,
            prop.size_sqft,
            prop.location,
            prop.developer,
            prop.building_age,
            prop.total_floors,
            prop.amenities,
          ]
        );
        propertyId = res.rows[0].id;

        await client.query(
          `INSERT INTO property_financials
            (property_id, property_price, transaction_costs, total_investment_cost, price_per_sqft, gross_yield, net_yield, annual_appreciation)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [
            propertyId,
            prop.property_price,
            prop.transaction_costs,
            prop.total_investment_cost,
            prop.price_per_sqft,
            prop.gross_yield,
            prop.net_yield,
            prop.annual_appreciation,
          ]
        );

        await client.query(
          `INSERT INTO property_funding
            (property_id, total_tokens, token_price, funding_closing_date, current_valuation, total_tokens_remaining)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [
            propertyId,
            prop.total_tokens,
            prop.token_price,
            prop.funding_closing_date,
            prop.current_valuation,
            prop.total_tokens,
          ]
        );

        await client.query(
          `INSERT INTO property_leasing
            (property_id, leasing_strategy, occupancy_rate, projected_annual_rent, rental_payment_schedule)
           VALUES ($1,$2,$3,$4,$5)`,
          [
            propertyId,
            prop.leasing_strategy,
            prop.occupancy_rate,
            prop.projected_annual_rent,
            prop.rental_payment_schedule,
          ]
        );

        await client.query(
          `INSERT INTO property_media
            (property_id, image_url, document_url, investment_tag)
           VALUES ($1,$2,$3,$4)`,
          [propertyId, prop.image_url, null, prop.investment_tag]
        );

        await client.query("COMMIT");
        console.log(`✅ Saved "${prop.title}" to DB (id=${propertyId}, tokenPrice=₹${prop.token_price})`);
      } catch (err) {
        await client.query("ROLLBACK");
        console.error(`❌ DB insert failed for "${prop.title}":`, err.message);
        continue;
      } finally {
        client.release();
      }
    }

    const tokenSymbol = "OWN" + propertyId;
    const chainResult = await createPropertyOnChain(
      prop.title,
      prop.location,
      propertyId,
      prop.total_investment_cost,
      prop.total_tokens,
      tokenSymbol
    );

    if (chainResult.success && chainResult.onChainPropertyId) {
      await db.query(
        `UPDATE properties SET on_chain_property_id = $1, token_address = $2 WHERE id = $3`,
        [chainResult.onChainPropertyId, chainResult.tokenAddress, propertyId]
      );
      console.log(`   🔗 Linked onChainId=${chainResult.onChainPropertyId}, token=${chainResult.tokenAddress}`);
    } else {
      console.error(`   ⚠️ On-chain deployment failed for "${prop.title}":`, chainResult.error);
    }
  }

  await db.end();
}

seedDemoProperties().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
