/**
 * OWNLY AI — Tool Catalogue
 *
 * This module is the single source of truth for which tools exist and which
 * roles may use them.  All tools are READ-ONLY.
 *
 * Phases 3–4 active:
 *   - Phase 3: searchKnowledgeBase (RAG)
 *   - Phase 4: 10 live PostgreSQL property tools (searchProperties,
 *     getPropertyDetails, getPropertyLocation, getPropertyAmenities,
 *     getPropertyValuation, getPropertyRentalInformation, getPropertyReraDetails,
 *     getPropertyAvailability, getPropertyInvestmentDetails,
 *     comparePropertyInformation)
 *   - Phases 5–7 tools are activated incrementally after Phase 4 tests pass.
 *
 * Tool execution contract:
 *   execute(args, context) → { ok: boolean, data?: any, error?: string }
 *   context = { userId, role, db }
 */

const propertyTools = require('./propertyTools');
const investorTools = require('./investorTools');
const builderTools = require('./builderTools');
const calculatorTools = require('./calculatorTools');

// ── Role constants ─────────────────────────────────────────────────────────────
const ROLES = {
  ALL: ['VISITOR', 'INVESTOR', 'BUILDER', 'ADMIN'],
  AUTHENTICATED: ['INVESTOR', 'BUILDER', 'ADMIN'],
  INVESTOR_ONLY: ['INVESTOR'],
  BUILDER_ONLY: ['BUILDER'],
};

const searchKnowledgeBase = {
  name: 'searchKnowledgeBase',
  description: 'Search OWNLY knowledge documents for FAQs, process guides, and platform policies.',
  allowedRoles: ROLES.ALL,
  enabled: true,
  declaration: {
    name: 'searchKnowledgeBase',
    description: 'Search OWNLY platform knowledge documents for FAQs, fees, and policy information. Use before answering questions about how OWNLY works, KYC, investments, exits, or platform rules. Cite returned source titles in the answer.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'The question or topic to search for.' },
        limit: { type: 'integer', description: 'Maximum number of passages to return (1-8). Optional, defaults to 5.' },
      },
      required: ['query'],
    },
  },
  async execute(args, context) {
    const { executeSearchKnowledgeBase } = require('../rag/tool');
    return executeSearchKnowledgeBase(args, context);
  },
};

// Back-compat Phase 2 catalogue aliases (not exposed to LLM; Phase 4 tools below are enabled)
const listProperties = {
  ...propertyTools.searchProperties,
  name: 'listProperties',
  enabled: false,
};

const getPropertyDetail = {
  ...propertyTools.getPropertyDetails,
  name: 'getPropertyDetail',
  enabled: false,
};

// Phase 7: Deterministic financial calculators replace the Phase 2 stubs below
const calculateTokenAllocation = calculatorTools.calculateTokenAllocation;
const calculateNAV = calculatorTools.calculateNAV;
const calculateRentalIncome = calculatorTools.calculateRentalIncome;
const calculateEstimatedReturn = calculatorTools.calculateEstimatedReturn;
const calculateExitProceeds = calculatorTools.calculateExitProceeds;
const calculateOwnershipMetrics = calculatorTools.calculateOwnershipMetrics;

// Back-compat Phase 2 builder aliases (Phase 6 tools below are enabled)
const getBuilderProjectPublic = {
  ...builderTools.getBuilderProjectDetails,
  name: 'getBuilderProjectPublic',
  enabled: false,
};

// Back-compat Phase 2 investor aliases (disabled in LLM declaration; Phase 5 tools are active)
const getMyPortfolioSummary = {
  ...investorTools.getInvestorPortfolio,
  name: 'getMyPortfolioSummary',
  enabled: false,
};

const getMyTransactions = {
  ...investorTools.getInvestorTransactions,
  name: 'getMyTransactions',
  enabled: false,
};

const getMyRentalIncome = {
  ...investorTools.getRentalIncomeHistory,
  name: 'getMyRentalIncome',
  enabled: false,
};

// Phase 7 calculateOwnershipMetrics defined above alongside other calculators

// Phase 6: Builder portal tools replace the old Phase 2 stubs below
const getMyProjects = builderTools.getMyProjects;

// ── All tools in catalogue order ───────────────────────────────────────────────
const ALL_TOOLS = [
  searchKnowledgeBase,
  // Phase 4: Live property information tools (enabled)
  propertyTools.searchProperties,
  propertyTools.getPropertyDetails,
  propertyTools.getPropertyLocation,
  propertyTools.getPropertyAmenities,
  propertyTools.getPropertyValuation,
  propertyTools.getPropertyRentalInformation,
  propertyTools.getPropertyReraDetails,
  propertyTools.getPropertyAvailability,
  propertyTools.getPropertyInvestmentDetails,
  propertyTools.comparePropertyInformation,
  // Back-compat aliases & upcoming Phase 5–7 tools
  listProperties,
  getPropertyDetail,
  // Phase 7: Deterministic financial calculators (enabled)
  calculateTokenAllocation,
  calculateNAV,
  calculateRentalIncome,
  calculateEstimatedReturn,
  calculateExitProceeds,
  getBuilderProjectPublic,
  getBuilderProjectPublic,
  // Phase 5: Investor & portfolio tools (enabled, INVESTOR only)
  investorTools.getInvestorProfile,
  investorTools.getInvestorPortfolio,
  investorTools.getInvestorTokens,
  investorTools.getInvestorTransactions,
  investorTools.getRentalIncomeHistory,
  investorTools.getInvestmentHistory,
  investorTools.getInvestorInvestmentSummary,
  investorTools.getTokenTransferHistory,
  investorTools.getInvestorExitInformation,
  getMyPortfolioSummary,
  getMyTransactions,
  getMyRentalIncome,
  calculateOwnershipMetrics,
  // Phase 6: Builder portal tools (enabled)
  builderTools.searchBuilderProjects,
  builderTools.getBuilderDetails,
  builderTools.getBuilderProjectDetails,
  builderTools.getProjectFundingStatus,
  builderTools.getProjectMilestones,
  builderTools.getProjectProgress,
  builderTools.getProjectUpdates,
  builderTools.getProjectEscrowInformation,
  builderTools.getProjectVerificationStatus,
  builderTools.getProjectCompletionInformation,
  getMyProjects,
  getBuilderProjectPublic,
];

/**
 * Get the tools visible to a given role.
 * This is the ONLY function the agent calls — never bypass it.
 *
 * @param {'VISITOR'|'INVESTOR'|'BUILDER'|'ADMIN'} role
 * @returns {Array} filtered tool objects
 */
function getToolsForRole(role) {
  return ALL_TOOLS.filter(tool => tool.allowedRoles.includes(role));
}

/**
 * Get only the tools that have a real implementation (enabled === true)
 * and are allowed for the role. This is what the agent exposes to the LLM —
 * stub tools are never declared, so the model cannot call them.
 *
 * @param {'VISITOR'|'INVESTOR'|'BUILDER'|'ADMIN'} role
 * @returns {Array} enabled tool objects
 */
function getEnabledToolsForRole(role) {
  return getToolsForRole(role).filter(tool => tool.enabled === true);
}

/**
 * Find a tool by name, verifying the caller's role is authorised.
 *
 * @param {string} name
 * @param {string} role
 * @returns {object|null} tool object or null if not found / not authorised
 */
function getToolByName(name, role) {
  const tool = ALL_TOOLS.find(t => t.name === name);
  if (!tool) return null;
  if (!tool.allowedRoles.includes(role)) return null;
  return tool;
}

module.exports = { getToolsForRole, getEnabledToolsForRole, getToolByName, ALL_TOOLS };
