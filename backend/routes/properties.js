const express = require("express");
const router = express.Router();
const { 
  addProperty, 
  getAllProperties, 
  getPropertyById, 
  deleteProperty, 
  searchReraProperties,
  updatePropertyValuation,
  getPropertyValuationHistory
} = require("../controllers/propertyController");
const authMiddleware = require("../middleware/authMiddleware");
const requireAdmin = require("../middleware/requireAdmin");

router.post("/add", authMiddleware, requireAdmin, addProperty);
router.get("/", getAllProperties);
router.get("/rera/search", authMiddleware, requireAdmin, searchReraProperties);
router.get("/:id", getPropertyById);
router.delete("/:id", authMiddleware, requireAdmin, deleteProperty);

// Admin Dynamic Valuation Routes
router.patch("/:id/valuation", authMiddleware, requireAdmin, updatePropertyValuation);
router.post("/:id/valuation", authMiddleware, requireAdmin, updatePropertyValuation);
router.get("/:id/valuation/history", authMiddleware, getPropertyValuationHistory);

module.exports = router;