/* ═══════════════════════════════════════════════════
   OWNLY — TypeScript Type Definitions
   Mapped from database schema.sql
   ═══════════════════════════════════════════════════ */

// ── Users ──────────────────────────────────────────
export interface User {
  id: number;
  fname: string;
  mname?: string;
  lname: string;
  email: string;
  role: 'INVESTOR' | 'BUILDER' | 'ADMIN';

  // Builder info
  company_name?: string;
  company_reg_id?: string;
  builder_status: 'NOT_APPLICABLE' | 'PENDING' | 'VERIFIED' | 'REJECTED';
  rera_number?: string;
  gst_number?: string;
  website?: string;
  portfolio_url?: string;

  // Wallet
  wallet_address?: string;
  wallet_status: 'NOT_CONNECTED' | 'CONNECTED';

  // KYC
  id_proof_type?: string;
  id_proof_number?: string;
  id_proof_image?: string;
  selfie_image?: string;
  kyc_status: 'NOT_SUBMITTED' | 'SUBMITTED' | 'VERIFIED' | 'REJECTED';
  kyc_rejection_reason?: string;

  created_at: string;
}

// ── Properties ─────────────────────────────────────
export interface Property {
  id: number;
  title: string;
  property_type: string;
  status: 'AVAILABLE' | 'FUNDED' | 'EXITED' | 'UNDER_MAINTENANCE';
  size_sqft: number;
  location: string;
  developer: string;
  building_age: number;
  total_floors: number;
  amenities: string;
  rera_id: string;
  source: 'ADMIN' | 'BUILDER';
  builder_project_id?: number;
  listed_by?: number;
  created_at: string;
}

// ── Property Financials ────────────────────────────
export interface PropertyFinancials {
  id: number;
  property_id: number;
  property_price: number;
  transaction_costs: number;
  total_investment_cost: number;
  price_per_sqft: number;
  gross_yield: number;
  net_yield: number;
  annual_appreciation: number;
  predicted_roi: number;
}

// ── Property Funding ───────────────────────────────
export interface PropertyFunding {
  id: number;
  property_id: number;
  total_tokens: number;
  token_price: number;
  funded_amount: number;
  funding_percentage: number;
  investor_count: number;
  funding_closing_date: string;
  current_valuation: number;
  current_nav?: number;
  last_valuation_date?: string;
  total_tokens_sold: number;
  total_tokens_remaining: number;
}

// ── Property Leasing ───────────────────────────────
export interface PropertyLeasing {
  id: number;
  property_id: number;
  leasing_strategy: string;
  occupancy_rate: number;
  projected_annual_rent: number;
  rental_payment_schedule: string;
  total_rent_received: number;
  total_rent_distributed: number;
  property_manager: string;
  property_manager_fee: number;
}

// ── Property Media ─────────────────────────────────
export interface PropertyMedia {
  id: number;
  property_id: number;
  image_url: string;
  document_url: string;
  investment_tag: string;
}

// ── Listing card (combined from GET /properties) ───
export interface PropertyListing {
  id: number;
  title: string;
  property_type: string;
  status: string;
  size_sqft: number;
  location: string;
  developer: string;
  building_age: number;
  total_floors: number;
  amenities: string;
  rera_id: string;
  source: string;
  created_at: string;
  // Joined financials
  property_price: number;
  gross_yield: number;
  net_yield: number;
  // Joined funding
  total_tokens: number;
  token_price: number;
  funding_percentage: number;
  current_valuation?: number;
  current_nav?: number;
  last_valuation_date?: string;
  // Joined media
  image_url: string;
  investment_tag: string;
}

// ── Full property detail ───────────────────────────
export interface PropertyDetail {
  property: Property;
  financials: PropertyFinancials;
  funding: PropertyFunding;
  leasing: PropertyLeasing;
  media: PropertyMedia;
  updates?: ProjectUpdate[];
}

// ── Builder Projects ───────────────────────────────
export interface BuilderProject {
  id: number;
  builder_id: number;
  title: string;
  property_type: string;
  location: string;
  description: string;
  total_funding_goal: number;
  funded_amount: number;
  funding_deadline: string;
  construction_start: string;
  expected_completion: string;
  total_tokens: number;
  token_price: number;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'LIVE' | 'COMPLETED';
  rejection_reason?: string;
  created_at: string;
  // Joined
  fname?: string;
  lname?: string;
  email?: string;
  company_name?: string;
  document_count?: number;
  milestone_count?: number;
}

// ── Milestones ─────────────────────────────────────
export interface ProjectMilestone {
  id: number;
  project_id: number;
  milestone_name: string;
  description: string;
  funding_percentage: number;
  due_date: string;
  status: 'PENDING' | 'COMPLETED';
  completed_at?: string;
}

// ── Documents ──────────────────────────────────────
export interface ProjectDocument {
  id: number;
  project_id: number;
  document_type: string;
  document_url: string;
  uploaded_at: string;
}

// ── Investments ────────────────────────────────────
export interface Investment {
  id: number;
  user_id: number;
  property_id: number;
  tokens_owned: number;
  invested_amount: number;
  transaction_hash: string;
  created_at: string;
  // Joined
  title?: string;
  location?: string;
  property_type?: string;
  property_status?: string;
  token_price?: number;
  total_tokens?: number;
  current_valuation?: number;
  current_nav?: number;
  current_value?: number;
  unrealized_pl?: number;
  return_percentage?: number;
  funding_percentage?: number;
  gross_yield?: number;
  net_yield?: number;
  predicted_roi?: number;
  image_url?: string;
  ownership_percentage?: number;
  estimated_annual_return?: number;
}

// ── Transactions ───────────────────────────────────
export interface Transaction {
  id: number;
  user_id: number;
  property_id: number;
  amount: number;
  type: 'INVEST' | 'RENTAL' | 'WITHDRAW';
  transaction_hash: string;
  status: 'PENDING' | 'SUCCESS' | 'FAILED';
  created_at: string;
  property_title?: string;
  location?: string;
}

// ── KYC ────────────────────────────────────────────
export interface KYCSubmission {
  id_proof_type: string;
  id_proof_number: string;
  id_proof_image: string;
  selfie_image: string;
}

// ── Builder Verification ───────────────────────────
export interface BuilderVerification {
  id: number;
  builder_id: number;
  gst_certificate_url: string;
  incorporation_cert_url: string;
  company_pan_url: string;
  rera_certificate_url: string;
  director_id_url: string;
  cin_number: string;
  mca_check_status: 'PENDING' | 'PASSED' | 'FAILED';
  mca_company_name: string;
  mca_company_status: string;
  mca_director_name: string;
  mca_checked_at: string;
  rera_reg_number: string;
  rera_check_status: 'PENDING' | 'PASSED' | 'FAILED';
  rera_checked_at: string;
  admin_review_status: 'PENDING' | 'APPROVED' | 'REJECTED';
  admin_notes: string;
  reviewed_by: number;
  reviewed_at: string;
  submitted_at: string;
}

// ── Rental Distributions ───────────────────────────
export interface RentalDistribution {
  id: number;
  property_id: number;
  total_rental_amount: number;
  month: string;
  year: number;
  distributed_at: string;
  title?: string;
}

// ── Portfolio Summary ──────────────────────────────
export interface PortfolioSummary {
  total_invested: number;
  total_tokens_owned: number;
  total_properties: number;
  total_current_value?: number;
  total_pl?: number;
  total_return_percentage?: number;
  average_yield?: number | null;
  weighted_yield?: number | null;
  total_yield_yr?: number;
}

// ── Valuation History ─────────────────────────────
export interface ValuationHistory {
  id: number;
  property_id: number;
  previous_valuation: number;
  new_valuation: number;
  previous_nav?: number;
  new_nav?: number;
  source: string;
  admin_id?: number;
  notes?: string;
  created_at: string;
  admin_fname?: string;
  admin_lname?: string;
  admin_email?: string;
}

export interface ValuationUpdateResponse {
  message: string;
  valuation: {
    property_id: number;
    title: string;
    previous_valuation: number;
    current_valuation: number;
    previous_nav: number;
    current_nav: number;
    total_tokens: number;
    price_appreciation_pct: number;
    affected_investors: number;
    total_tokens_held: number;
    history_id: number;
    updated_at: string;
  };
}

// ── Auth ───────────────────────────────────────────
export interface LoginResponse {
  message: string;
  token: string;
  user: {
    id: number;
    fname: string;
    lname: string;
    email: string;
    role: string;
    wallet_status: string;
    kyc_status: string;
  };
}

export interface SignupPayload {
  fname: string;
  mname?: string;
  lname: string;
  email: string;
  password: string;
  role?: string;
  company_name?: string;
  company_reg_id?: string;
  license_url?: string;
}

export interface ProjectUpdate {
  id: number;
  project_id: number;
  author: string;
  title: string;
  description: string;
  photos_count: number;
  photos?: string[];
  created_at: string;
}

export interface ProjectDetailsResponse {
  project: BuilderProject;
  milestones: ProjectMilestone[];
  documents: ProjectDocument[];
  updates: ProjectUpdate[];
}

export interface ReraProperty {
  rera_id: string;
  title: string;
  developer: string;
  location: string;
  property_type: string;
  size_sqft: number;
  building_age: number;
  total_floors: number;
  amenities: string;
  property_price: number;
  transaction_costs: number;
  gross_yield: number;
  net_yield: number;
  annual_appreciation: number;
  predicted_roi: number;
  total_tokens: number;
  token_price: number;
  funding_closing_date: string;
  leasing_strategy: string;
  occupancy_rate: number;
  projected_annual_rent: number;
  image_url: string;
  investment_tag: string;
  rera_status: string;
  completion_date?: string;
  land_area_acres?: number;
}

// ── AI Chat ────────────────────────────────────────────────────────────────
export interface ChatMessage {
  id?: number;
  role: 'user' | 'assistant';
  content: string;
  created_at?: string;
}

export interface ChatSession {
  id: number;
  role_at_creation: string;
  created_at: string;
  updated_at: string;
}

export interface ChatRequest {
  message: string;
  session_id?: number | null;
  /** Visitors only: conversation history kept in browser memory */
  guest_history?: Array<{ role: 'user' | 'assistant'; content: string }>;
}

export interface ChatResponse {
  reply: string;
  session_id: number | null;
  tool_calls: number;
}
