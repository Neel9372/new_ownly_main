// Test script to verify backend update insertion and retrieval
const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "../../.env") });
const db = require("../db");
const { getPropertyById } = require("../controllers/propertyController");

async function test() {
  try {
    const projectId = 9;
    const propertyId = 53;

    console.log("1. Cleaning old updates for project 9...");
    await db.query("DELETE FROM project_updates WHERE project_id = $1", [projectId]);

    console.log("2. Inserting mock update with base64 photos...");
    const mockPhotos = [
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="
    ];

    const insertRes = await db.query(
      `INSERT INTO project_updates (project_id, author, title, description, photos_count, photos)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [projectId, "dundur mifflin builder", "Foundation Poured", "Concrete slab has been successfully poured for the foundation.", 2, JSON.stringify(mockPhotos)]
    );
    console.log("✅ Inserted update:", insertRes.rows[0]);

    console.log("3. Retrieving property details for property 53...");
    // Mock express req/res
    const req = { params: { id: propertyId } };
    const res = {
      json: (data) => {
        console.log("✅ API returned data successfully!");
        console.log("   Property title:", data.property.title);
        console.log("   Updates count:", data.updates.length);
        if (data.updates.length > 0) {
          console.log("   First update title:", data.updates[0].title);
          console.log("   First update photos:", data.updates[0].photos);
        }
      },
      status: (code) => ({
        json: (err) => {
          console.error("❌ API failed with status", code, err);
        }
      })
    };

    await getPropertyById(req, res);
    process.exit(0);
  } catch (err) {
    console.error("❌ Test failed:", err);
    process.exit(1);
  }
}

test();
