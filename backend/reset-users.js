const bcrypt = require("bcrypt");
require("dotenv").config({ path: "../.env" });
const db = require("./db");

async function resetUsers() {
  const client = await db.connect();
  try {
    console.log("🔄 Starting User Cleanup & Account Synchronization...");

    await client.query("BEGIN");

    // 1. Clear dependent user tables to avoid foreign key issues
    await client.query("DELETE FROM transactions;");
    await client.query("DELETE FROM investments;");
    await client.query("DELETE FROM builder_verifications;");
    
    // Dissociate properties/projects listed by deleted users
    await client.query("UPDATE properties SET listed_by = NULL, builder_project_id = NULL;");
    await client.query("DELETE FROM project_documents;");
    await client.query("DELETE FROM project_milestones;");
    await client.query("DELETE FROM builder_projects;");


    // 2. Delete ALL existing users
    await client.query("DELETE FROM users;");
    console.log("🗑️  Removed all old user accounts.");

    // 3. Define the exact 3 accounts requested by user
    const usersToCreate = [
      {
        fname: "Neel",
        lname: "Parekh",
        email: "neeluparekh001@gmail.com",
        passwordRaw: "Hello@1234",
        role: "INVESTOR",
        kyc_status: "VERIFIED",
        wallet_status: "NOT_CONNECTED",
        builder_status: "NOT_APPLICABLE"
      },
      {
        fname: "Ownly",
        lname: "Admin",
        email: "admin@ownly.in",
        passwordRaw: "Admin@1234",
        role: "ADMIN",
        kyc_status: "VERIFIED",
        wallet_status: "NOT_CONNECTED",
        builder_status: "NOT_APPLICABLE"
      },
      {
        fname: "Ownly",
        lname: "Builder",
        email: "builder@ownly.in",
        passwordRaw: "Builder@1234",
        role: "BUILDER",
        company_name: "Ownly Realty & Constructions Ltd.",
        company_reg_id: "REG99887766",
        builder_status: "VERIFIED",
        kyc_status: "VERIFIED",
        wallet_status: "NOT_CONNECTED"
      }
    ];

    // 4. Insert each user
    for (const u of usersToCreate) {
      const hashedPassword = await bcrypt.hash(u.passwordRaw, 10);
      const res = await client.query(
        `INSERT INTO users (fname, lname, email, password, role, kyc_status, wallet_status, builder_status, company_name, company_reg_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING id, fname, lname, email, role`,
        [
          u.fname,
          u.lname,
          u.email,
          hashedPassword,
          u.role,
          u.kyc_status,
          u.wallet_status,
          u.builder_status,
          u.company_name || null,
          u.company_reg_id || null
        ]
      );
      const created = res.rows[0];
      console.log(`✅ Created ${created.role} User: ${created.email} (ID: ${created.id})`);
    }

    await client.query("COMMIT");
    console.log("\n🎉 User reset complete! Only the 3 requested accounts exist now.");
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("❌ Reset failed:", err);
  } finally {
    client.release();
    process.exit();
  }
}

resetUsers();
