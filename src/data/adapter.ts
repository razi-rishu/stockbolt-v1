import type { Database } from '@/types/database';
import type { InventorySettings } from '@/lib/inventory-settings';
import type { PartMatch } from '@/lib/part-rules';
import type { PackLineFields, ProductUnitRow } from '@/lib/packs';
import type { TaxReturn, TaxFiling, TaxFileResult, TaxReopenResult, TaxJurisdiction, FilingFrequency } from '@/lib/tax-return';

type Tables = Database['public']['Tables'];

// ── Re-exported table row types ───────────────────────────────────────────────
/** phase172 — UAE e-invoicing (E1) */
export interface CompanyEInvoiceFields {
  peppol_endpoint_id?: string | null;
  emirate_code?: string | null;
  /** phase197 — Oman zone (CL-13-OM), for PINT OM e-invoices. */
  om_zone_code?: string | null;
  registration_type?: string | null;
  registration_number?: string | null;
  registration_authority?: string | null;
  legal_name?: string | null;
  /** phase194 — Saudi national address parts, for ZATCA e-invoices. */
  address_street?: string | null;
  address_building_number?: string | null;
  address_district?: string | null;
  address_postal?: string | null;
}
export type Company = Tables['companies']['Row'] & CompanyEInvoiceFields;
export type Profile = Tables['profiles']['Row'];
export type CoaRow = Tables['chart_of_accounts']['Row'];
export type TaxRateRow = Tables['tax_rates']['Row'];
export type PaymentMethodRow = Tables['payment_methods']['Row'];
export type UnitRow = Tables['units_of_measure']['Row'];
export type WarehouseRow = Tables['warehouses']['Row'];
export type BankAccountRow = Tables['bank_accounts']['Row'];

// Phase 2 row types
export type CategoryRow = Tables['categories']['Row'];
export type BrandRow = Tables['brands']['Row'];
export type VehicleMakeRow = Tables['vehicle_makes']['Row'];
export type VehicleModelRow = Tables['vehicle_models']['Row'];
export type ProductRow = Tables['products']['Row'] & ProductEInvoiceFields & ProductBrandField;
/**
 * The brand's NAME, resolved from brand_id by products.list. Optional because
 * products.search and the other product queries do not embed it — read it only
 * from rows that came out of products.list.
 */
export interface ProductBrandField { brand_name?: string | null }
export type ProductCompatibilityRow = Tables['product_compatibility']['Row'] & CompatibilityVehicleFields;
export type ProductSupplierCodeRow = Tables['product_supplier_codes']['Row'];
// Phase 16 — structured geography. Optional here, so a form
// that does not edit them need not name them.
export interface ContactGeoFields {
  country_code?: string | null;
  region_id?:    string | null;
  area_id?:      string | null;
}
// Phase 58 (AC-4A) — e-invoice / tax-classification metadata. Same pattern as
// the geo fields.
export interface ProductEInvoiceFields {
  default_tax_treatment?: string | null; default_exemption_reason_code?: string | null;
  /** phase203 — extra details from the industry presets (src/lib/product-attributes.ts). */
  attributes?: Record<string, string | number> | null;
}
export interface ContactEInvoiceFields {
  buyer_type?: string | null; place_of_supply_code?: string | null;
  // phase172 (UAE e-invoicing E1): Peppol id (scheme 0235), emirate, free zone.
  peppol_endpoint_id?: string | null; emirate_code?: string | null; is_free_zone?: boolean | null;
  /** phase194 — Saudi national address parts, for ZATCA standard invoices. */
  address_building_number?: string | null; address_district?: string | null;
  /** phase197 — Oman zone (CL-13-OM), for PINT OM e-invoices. */
  om_zone_code?: string | null;
}
// Phase 62 (AC-7A) — India TDS vendor configuration. Same intersection pattern:
// the columns are live but not yet in the generated Database types.
export interface ContactTdsFields {
  pan?: string | null;
  tds_section_code?: string | null;
  tds_deductee_type?: string | null;
  lower_deduction_rate?: number | null;
  /** phase201 — India MSME supplier: 'micro' | 'small' | 'medium' (null = not MSME). */
  msme_category?: string | null;
  /** phase201 — Udyam registration number, UDYAM-XX-00-0000000. */
  udyam_number?: string | null;
}
export interface InvoiceEInvoiceFields {
  is_export?: boolean | null; place_of_supply_code?: string | null;
  /** phase172 — PINT AE BTAE-02, eight 0/1 positions (src/lib/uae-einvoice.ts). */
  transaction_flags?: string | null;
}
export interface InvoiceItemEInvoiceFields {
  tax_treatment?: string | null; exemption_reason_code?: string | null;
  /** phase204 — the expense line this invoice line charges back to the customer. */
  source_expense_item_id?: string | null;
}
export type ContactRow = Tables['contacts']['Row'] & ContactGeoFields & ContactEInvoiceFields & ContactTdsFields;
export type PriceLevelRow = Tables['price_levels']['Row'];
export type ProductPriceLevelRow = Tables['product_price_levels']['Row'];

// ── Insert helpers (used by seed services) ───────────────────────────────────
export type CoaInsert = Omit<Tables['chart_of_accounts']['Insert'], 'id' | 'created_at' | 'updated_at'>;
export type CoaUpdate = Tables['chart_of_accounts']['Update'];
export type TaxRateInsert = Omit<Tables['tax_rates']['Insert'], 'id' | 'created_at' | 'updated_at'>;
export type PaymentMethodInsert = Omit<Tables['payment_methods']['Insert'], 'id' | 'created_at' | 'updated_at'>;
export type UnitInsert = Omit<Tables['units_of_measure']['Insert'], 'id' | 'created_at' | 'updated_at'>;
/** branch_id may be left out: the database puts the warehouse in the company's
 *  default branch. The column is NOT NULL, so the generated type demands it. */
export type WarehouseInsert = Omit<Tables['warehouses']['Insert'], 'id' | 'created_at' | 'updated_at' | 'branch_id'> & { branch_id?: string };
export type BankAccountInsert = Omit<Tables['bank_accounts']['Insert'], 'id' | 'created_at' | 'updated_at'>;
export type CompanyUpdate = Tables['companies']['Update'] & CompanyEInvoiceFields;

// Phase 2 insert/update types
export type CategoryInsert = Omit<Tables['categories']['Insert'], 'id' | 'created_at' | 'updated_at'>;
export type CategoryUpdate = Tables['categories']['Update'];
export type BrandInsert = Omit<Tables['brands']['Insert'], 'id' | 'created_at' | 'updated_at'>;
export type BrandUpdate = Tables['brands']['Update'];
export type VehicleMakeInsert = Omit<Tables['vehicle_makes']['Insert'], 'id' | 'created_at'>;
export type VehicleModelInsert = Omit<Tables['vehicle_models']['Insert'], 'id' | 'created_at'>;

// ── Phase 32 — deep vehicle hierarchy (new tables; not in generated DB types yet)
export interface VehicleEngineRow {
  id: string; company_id: string | null; engine_code: string;
  displacement_cc: number | null; fuel_type: string | null; power_hp: number | null;
  description: string | null; is_active: boolean;
  external_source: string | null; external_ref: string | null;
  created_at: string; updated_at: string;
}
export interface VehicleEngineInsert {
  company_id?: string | null; engine_code: string;
  displacement_cc?: number | null; fuel_type?: string | null; power_hp?: number | null;
  description?: string | null; is_active?: boolean;
  external_source?: string | null; external_ref?: string | null;
}
export interface VehicleGenerationRow {
  id: string; model_id: string; name: string; code: string | null;
  year_from: number | null; year_to: number | null; is_active: boolean;
  external_source: string | null; external_ref: string | null;
  created_at: string; updated_at: string;
}
export interface VehicleGenerationInsert {
  model_id: string; name: string; code?: string | null;
  year_from?: number | null; year_to?: number | null; is_active?: boolean;
  external_source?: string | null; external_ref?: string | null;
}
export interface VehicleVariantRow {
  id: string; generation_id: string; engine_id: string | null; label: string | null;
  transmission: string | null; drive_type: string | null; fuel_type: string | null;
  year_from: number | null; year_to: number | null; chassis_code: string | null;
  is_active: boolean; external_source: string | null; external_ref: string | null;
  created_at: string; updated_at: string;
}
export interface VehicleVariantInsert {
  generation_id: string; engine_id?: string | null; label?: string | null;
  transmission?: string | null; drive_type?: string | null; fuel_type?: string | null;
  year_from?: number | null; year_to?: number | null; chassis_code?: string | null;
  is_active?: boolean; external_source?: string | null; external_ref?: string | null;
}
/** Phase 32 — compatibility can now target a generation/variant for precise fitment. */
export interface CompatibilityVehicleFields {
  generation_id?: string | null;
  variant_id?: string | null;
}
/** Phase 32 C8 — one flat CSV row for the bulk vehicle importer. */
export interface VehicleImportRow {
  make: string; model: string; generation?: string;
  year_from?: string; year_to?: string; engine_code?: string;
  fuel?: string; transmission?: string; drive?: string; chassis?: string;
}
export interface VehicleImportResult {
  rows: number; makes_created: number; models_created: number;
  generations_created: number; variants_created: number; engines_created: number;
}
export type ProductInsert = Omit<Tables['products']['Insert'], 'id' | 'created_at' | 'updated_at'> & ProductEInvoiceFields;
export type ProductUpdate = Tables['products']['Update'] & ProductEInvoiceFields;
export type ProductCompatibilityInsert = Omit<Tables['product_compatibility']['Insert'], 'id' | 'created_at'> & CompatibilityVehicleFields;
export type ProductSupplierCodeInsert = Omit<Tables['product_supplier_codes']['Insert'], 'id' | 'created_at' | 'updated_at'>;
export type ContactInsert = Omit<Tables['contacts']['Insert'], 'id' | 'created_at' | 'updated_at'> & ContactGeoFields & ContactEInvoiceFields & ContactTdsFields;
export type ContactUpdate = Tables['contacts']['Update'] & ContactGeoFields & ContactEInvoiceFields & ContactTdsFields;
export type PriceLevelInsert = Omit<Tables['price_levels']['Insert'], 'id' | 'created_at' | 'updated_at'>;
export type PriceLevelUpdate = Tables['price_levels']['Update'];
export type ProductPriceLevelInsert = Omit<Tables['product_price_levels']['Insert'], 'id' | 'created_at'>;

// code → id mapping returned after COA seeding
export type CoaMap = Record<string, string>;

// ── Phase 11 — Print config ───────────────────────────────────────────────────
export interface PrintConfig {
  invoice_template:     'classic' | 'bilingual' | 'thermal';
  quote_template:       'classic' | 'bilingual';
  statement_template:   'classic';
  credit_note_template: 'classic' | 'bilingual';
  debit_note_template:  'classic' | 'bilingual';
  po_template:          'classic' | 'bilingual';
  bill_template:        'classic' | 'bilingual';
  footer_en:            string;
  footer_ar:            string;
  show_salesperson:     boolean;
  show_due_date:        boolean;
  show_bank_details:    boolean;
  accent_color:         string;
}

// ── Auth API ──────────────────────────────────────────────────────────────────
export interface AuthAPI {
  signUp(params: {
    email: string;
    password: string;
    first_name?: string;
    last_name?: string;
  }): Promise<{ user_id: string }>;
  signIn(params: { email: string; password: string }): Promise<{ user_id: string }>;
  /** Starts an OAuth redirect flow; the browser leaves the app and returns to /auth/callback. */
  signInWithOAuth(provider: 'google'): Promise<void>;
  signOut(): Promise<void>;
  getCurrentUserId(): Promise<string | null>;
  getSession(): Promise<{ user_id: string; email: string } | null>;
  onAuthStateChange(
    callback: (event: 'SIGNED_IN' | 'SIGNED_OUT', user_id: string | null) => void,
  ): () => void;
  sendPasswordResetEmail(email: string): Promise<void>;
  /** Sends the sign-up confirmation email again (link expired, or it never arrived). */
  resendSignupEmail(email: string): Promise<void>;
  updatePassword(password: string): Promise<void>;
  // phase216 — two-step sign-in. The database refuses a password-only session
  // of a user who has an authenticator; these are the screens' side of it.
  /** This user has an authenticator and this session has not given its code. */
  secondStepDue(): Promise<boolean>;
  /** Give the code from any of the user's authenticators. */
  passSecondStep(code: string): Promise<void>;
  listAuthenticators(): Promise<Authenticator[]>;
  /** Begins adding one; nothing changes until confirmAuthenticator. */
  startAuthenticator(name: string): Promise<{ id: string; qr_code: string; secret: string }>;
  confirmAuthenticator(id: string, code: string): Promise<void>;
  removeAuthenticator(id: string): Promise<void>;
}
export interface Authenticator { id: string; name: string; created_at: string }

// ── Companies API ─────────────────────────────────────────────────────────────
export interface CompaniesAPI {
  list(): Promise<Company[]>;
  getById(id: string): Promise<Company | null>;
  update(id: string, data: CompanyUpdate): Promise<void>;
  uploadLogo(company_id: string, file: File): Promise<string>;
  getPrintConfig(company_id: string): Promise<PrintConfig>;
  savePrintConfig(company_id: string, config: PrintConfig): Promise<void>;
}

// ── Print Templates API (Phase 15 — customizable print engine) ─────────────────
// PrintTemplate / settings types live in the print engine; imported type-only.
export type {
  PrintTemplate, TemplateSettings, PrintDocumentType,
} from '@/modules/print/engine/types';
import type { PrintTemplate as PrintTemplateRow, PrintDocumentType as PrintDocType } from '@/modules/print/engine/types';

export interface PrintTemplatesAPI {
  /** All saved templates for a company (default first). */
  list(company_id: string): Promise<PrintTemplateRow[]>;
  /** Resolve the template to use for a doc type: per-doc default → global
   *  default → a synthesized classic fallback (never throws / never null). */
  getResolved(company_id: string, documentType: PrintDocType): Promise<PrintTemplateRow>;
  create(company_id: string, template: Partial<PrintTemplateRow> & { name: string }): Promise<PrintTemplateRow>;
  update(id: string, patch: Partial<PrintTemplateRow>): Promise<PrintTemplateRow>;
  duplicate(id: string, newName: string): Promise<PrintTemplateRow>;
  remove(id: string): Promise<void>;
  /** Make this template the company-wide default (clears any previous default). */
  setDefault(company_id: string, id: string): Promise<void>;
  /** Pin a template as the default for a specific document type. */
  setDocTypeDefault(company_id: string, documentType: PrintDocType, id: string): Promise<void>;
  /** Current per-document-type default assignments: { document_type → template_id }. */
  listDocTypeDefaults(company_id: string): Promise<Record<string, string>>;
  /** Remove a per-document-type default (falls back to the global default). */
  clearDocTypeDefault(company_id: string, documentType: PrintDocType): Promise<void>;
  /** Upload a letterhead image (the company's own A4 design); returns its public URL. */
  uploadLetterhead(company_id: string, file: File): Promise<string>;
}

// ── Profiles API ──────────────────────────────────────────────────────────────
export interface ProfilesAPI {
  getCurrent(): Promise<Profile | null>;
}

// ── Users & Roles (Phase 22) ───────────────────────────────────────────────
export type AppRole = 'admin' | 'accountant' | 'sales' | 'counter' | 'viewer' | 'hr';

/** phase140 — what an invite link shows before sign-in. */
export interface InvitePreview { company_name: string; role_key: string; role_name: string; email: string }

export interface CompanyInviteRow {
  id:          string;
  company_id:  string;
  email:       string;
  role:        AppRole;
  status:      'pending' | 'accepted' | 'revoked';
  /** phase140 — the secret in the invite link (/invite/<token>). */
  token?:      string;
  invited_by:  string | null;
  created_at:  string;
  accepted_at: string | null;
}

export interface PendingInvite {
  invite_id:    string;
  role:         AppRole;
  company_name: string;
}

/** A role row — the 5 system roles (is_system, company_id null) + per-company custom roles. */
export interface RoleRow {
  id:         string;
  company_id: string | null;
  key:        string;
  name:       string;
  is_system:  boolean;
}

export interface UsersAPI {
  /** Members (profiles) of the current company. */
  listUsers(company_id: string): Promise<Profile[]>;
  /** Pending invites for the current company (admin only). */
  listInvites(company_id: string): Promise<CompanyInviteRow[]>;
  /** The full role→permission matrix (global config, read by UI + RLS). */
  listRolePermissions(): Promise<{ role: AppRole; permission: string }[]>;
  /** Invite a teammate by email + role (admin only). Returns the invite id. */
  inviteUser(email: string, role: AppRole): Promise<string>;
  /** Revoke a pending invite (admin only). */
  revokeInvite(invite_id: string): Promise<void>;
  /** Change a member's role (admin only; last-admin guarded). */
  setRole(user_id: string, role: AppRole): Promise<void>;
  /** Activate / deactivate a member (admin only; last-admin guarded). */
  setActive(user_id: string, active: boolean): Promise<void>;
  /** Pending invite for the signed-in user's email (drives self-signup join). */
  myPendingInvite(): Promise<PendingInvite | null>;
  /** phase140 — public preview of an invite link (no sign-in needed); null when not pending. */
  getInvitePreview(token: string): Promise<InvitePreview | null>;
  /** Accept the pending invite → attach this user's profile to the company. */
  acceptInvite(): Promise<{ company_id: string; role: AppRole }>;

  // ── Custom roles (Phase 23) ──────────────────────────────────────────────
  /** All roles visible to the company: 5 system roles + this company's custom roles. */
  listRoles(): Promise<RoleRow[]>;
  /** The signed-in user's effective permission strings (drives UI gating). */
  myPermissions(): Promise<string[]>;
  /** Create a custom role (admin only). `users.manage` is never grantable. Returns the role key. */
  createRole(name: string, permissions: string[]): Promise<string>;
  /** Replace a custom role's name + permissions (admin only). */
  updateRole(roleKey: string, name: string, permissions: string[]): Promise<void>;
  /** Delete a custom role (admin only; blocked if any user still has it). */
  deleteRole(roleKey: string): Promise<void>;

  // ── Per-user permission overrides (Phase 26) ─────────────────────────────
  /** A user's overrides on top of their role (admin only). */
  getUserOverrides(userId: string): Promise<{ permission: string; mode: 'allow' | 'deny' }[]>;
  /** Replace a user's overrides (admin only). users.manage is never overridable. */
  setUserOverrides(userId: string, allow: string[], deny: string[]): Promise<void>;
}

// ── Salespeople (Phase 12.16) ─────────────────────────────────────────────
export interface SalespersonRow {
  id:             string;
  company_id:     string;
  name:           string;
  name_ar:        string | null;
  email:          string | null;
  phone:          string | null;
  commission_pct: number;
  is_active:      boolean;
  notes:          string | null;
  created_at:     string;
  updated_at:     string;
  /** phase129 — the employee this sales role belongs to (NOT NULL after phase130). */
  employee_id?:   string | null;
}
export type SalespersonInsert = Omit<SalespersonRow, 'id' | 'created_at' | 'updated_at' | 'employee_id'>;
export type SalespersonUpdate = Partial<Omit<SalespersonRow, 'id' | 'company_id' | 'created_at' | 'updated_at'>>;

export interface SalespeopleAPI {
  /** Active salespeople for pickers. Active-only by default. */
  list(company_id: string, opts?: { include_inactive?: boolean }): Promise<SalespersonRow[]>;
  getById(id: string): Promise<SalespersonRow | null>;
  create(row: SalespersonInsert): Promise<SalespersonRow>;
  update(id: string, row: SalespersonUpdate): Promise<void>;
  /** Soft delete — sets is_active=false. Historical sales keep the FK. */
  deactivate(id: string): Promise<void>;
  activate(id: string): Promise<void>;
}

// ── Onboarding API ────────────────────────────────────────────────────────────
export interface OnboardingRpcInput {
  company_name: string;
  company_name_ar: string;
  address: string;
  country_code: string;
  currency: string;
  fiscal_year_start: string;
  is_tax_registered: boolean;
  tax_id: string;
  full_name: string;
}

/** What a previous, interrupted onboarding already created (phase111 resume). */
export interface OnboardingSetupState {
  coa: CoaRow[];
  /** Tax rates seeded by onboarding (linked to COA accounts), not the trigger defaults. */
  linked_tax_rates: number;
  payment_method_names: string[];
  unit_codes: string[];
  warehouses: number;
}

export interface OnboardingAPI {
  /**
   * phase111: `resumed` is true when this user's company already exists (a
   * retry after a lost response); the caller then finishes the missing setup.
   */
  createCompanyAndProfile(input: OnboardingRpcInput): Promise<{ company_id: string; resumed: boolean; country_updated: boolean }>;
  getSetupState(company_id: string): Promise<OnboardingSetupState>;
  insertCoaBatch(rows: CoaInsert[]): Promise<CoaRow[]>;
  insertTaxRate(row: TaxRateInsert): Promise<void>;
  insertPaymentMethod(row: PaymentMethodInsert): Promise<void>;
  insertUnit(row: UnitInsert): Promise<void>;
  insertWarehouse(row: WarehouseInsert): Promise<{ id: string }>;
  insertBankAccount(row: BankAccountInsert): Promise<void>;
  getCoaByCodes(company_id: string, codes: string[]): Promise<CoaRow[]>;
}

// ── Phase 2 APIs ──────────────────────────────────────────────────────────────

/**
 * A project / job (phase104). Hand-written, as FixedAssetRow and
 * CompanyInviteRow are.
 *
 * Holds NO money. estimated_revenue / estimated_cost are a budget the operator
 * types; every ACTUAL figure is derived from gl_active at read time, because
 * the ledger is the only source of financial truth (AGENTS.md Rule 1).
 */
export interface ProjectRow {
  id: string;
  company_id: string;
  name: string;
  name_ar: string | null;
  contact_id: string | null;
  status: ProjectStatus;
  estimated_revenue: number;
  estimated_cost: number;
  start_date: string | null;
  end_date: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  created_by: string | null;
}

/** Mirrors the CHECK constraint on projects.status. */
export type ProjectStatus = 'planned' | 'active' | 'completed' | 'cancelled';

export type ProjectInsert = Omit<ProjectRow, 'id' | 'created_at' | 'updated_at'>;
export type ProjectUpdate = Partial<Omit<ProjectRow, 'id' | 'company_id' | 'created_at' | 'updated_at'>>;

/**
 * One row of the project profitability report (phase108).
 *
 * revenue / cost / margin are DERIVED from gl_active at read time — there is
 * deliberately no stored column for any of them (Rule 1). estimated_* are the
 * operator's budget, so the two sit side by side for comparison.
 *
 * revenue is INVOICED, not collected: income accounts are credited when an
 * invoice is confirmed, so a job can show revenue with nothing yet received.
 * That matches the P&L; collection is an AR-aging question.
 */
export interface ProjectProfitabilityRow {
  project_id:        string;
  name:              string;
  name_ar:           string | null;
  status:            ProjectStatus;
  contact_id:        string | null;
  contact_name:      string | null;
  start_date:        string | null;
  end_date:          string | null;
  estimated_revenue: number;
  estimated_cost:    number;
  revenue:           number;
  cost:              number;
  margin:            number;
  /**
   * How many ledger rows backed these figures. Lets the UI tell "nothing
   * posted yet" apart from "posted and nets to zero" — identical in the
   * numbers, very different in meaning.
   */
  gl_rows:           number;
}

/**
 * A document tagged to a project, in one shape for the project page (2026-12).
 * Read straight from the four document tables — a LIST of what was tagged,
 * not money: the project's revenue and cost still come from the ledger
 * (get_project_profitability), never from summing these totals.
 */
export type ProjectDocKind = 'quote' | 'invoice' | 'vendor_bill' | 'expense';
export interface ProjectDocumentRow {
  kind:         ProjectDocKind;
  id:           string;
  number:       string;
  date:         string;
  /** Customer for quotes / invoices, supplier for bills / expenses. */
  contact_id:   string | null;
  status:       string;
  currency:     string | null;
  total_amount: number;
}

export interface ProjectsAPI {
  list(company_id: string): Promise<ProjectRow[]>;
  getById(id: string): Promise<ProjectRow | null>;
  /** Quotes, invoices, vendor bills and expenses tagged to the project. */
  listDocuments(company_id: string, project_id: string): Promise<ProjectDocumentRow[]>;
  create(row: ProjectInsert): Promise<ProjectRow>;
  update(id: string, row: ProjectUpdate): Promise<void>;
  /**
   * Deleting is expected to FAIL once the project has been used: every
   * project_id foreign key is ON DELETE RESTRICT, so the database refuses
   * rather than orphaning a tagged ledger row. Callers surface the error;
   * the normal way to retire a job is status 'completed' or 'cancelled'.
   */
  remove(id: string): Promise<void>;
}

export interface CategoriesAPI {
  list(company_id: string): Promise<CategoryRow[]>;
  create(row: CategoryInsert): Promise<CategoryRow>;
  update(id: string, row: CategoryUpdate): Promise<void>;
  remove(id: string): Promise<void>;
}

export interface BrandsAPI {
  list(company_id: string): Promise<BrandRow[]>;
  create(row: BrandInsert): Promise<BrandRow>;
  update(id: string, row: BrandUpdate): Promise<void>;
  remove(id: string): Promise<void>;
  uploadLogo(company_id: string, brand_id: string, file: File): Promise<string>;
  /** Phase 32 C6 — re-point products off the duplicate onto the kept brand, then delete the duplicate (DEFINER, audited). */
  merge(keep_id: string, dup_id: string): Promise<void>;
}

export interface WarehousesManagementAPI {
  list(company_id: string): Promise<WarehouseRow[]>;
  create(row: WarehouseInsert): Promise<WarehouseRow>;
  update(id: string, row: Partial<WarehouseInsert>): Promise<void>;
  remove(id: string): Promise<void>;
}

export interface UnitsManagementAPI {
  list(company_id: string): Promise<UnitRow[]>;
  create(row: UnitInsert): Promise<UnitRow>;
  update(id: string, row: Partial<UnitInsert>): Promise<void>;
  remove(id: string): Promise<void>;
}

export interface VehicleMakesAPI {
  list(company_id: string): Promise<VehicleMakeRow[]>;
  create(row: VehicleMakeInsert): Promise<VehicleMakeRow>;
  update(id: string, name: string): Promise<void>;
  remove(id: string): Promise<void>;
  listModels(make_id: string): Promise<VehicleModelRow[]>;
  createModel(row: VehicleModelInsert): Promise<VehicleModelRow>;
  updateModel(id: string, row: Partial<VehicleModelInsert>): Promise<void>;
  removeModel(id: string): Promise<void>;
  // Phase 32 — deep hierarchy: generations → variants, + reusable engines.
  listGenerations(model_id: string): Promise<VehicleGenerationRow[]>;
  createGeneration(row: VehicleGenerationInsert): Promise<VehicleGenerationRow>;
  updateGeneration(id: string, row: Partial<VehicleGenerationInsert>): Promise<void>;
  removeGeneration(id: string): Promise<void>;
  listVariants(generation_id: string): Promise<VehicleVariantRow[]>;
  createVariant(row: VehicleVariantInsert): Promise<VehicleVariantRow>;
  updateVariant(id: string, row: Partial<VehicleVariantInsert>): Promise<void>;
  removeVariant(id: string): Promise<void>;
  listEngines(company_id: string): Promise<VehicleEngineRow[]>;
  createEngine(row: VehicleEngineInsert): Promise<VehicleEngineRow>;
  updateEngine(id: string, row: Partial<VehicleEngineInsert>): Promise<void>;
  removeEngine(id: string): Promise<void>;
  /** Phase 32 C8 — bulk hierarchical upsert from flat CSV rows (find-or-create by natural key). */
  importVehicles(rows: VehicleImportRow[]): Promise<VehicleImportResult>;
}

// ── Phase 12.18: SmartEntitySearch result shapes ──────────────────────────
export interface ProductSearchRow {
  id:            string;
  sku:           string;
  name:          string;
  name_ar:       string | null;
  oe_number:     string | null;
  barcode:       string | null;
  brand_id:      string | null;
  brand_name:    string | null;
  category_id:   string | null;
  category_name: string | null;
  unit_id:       string | null;
  unit_code:     string | null;
  selling_price: number;
  is_active:     boolean;
  match_rank:    number;
}
export interface ProductSearchInput {
  company_id:        string;
  q?:                string;
  limit?:            number;
  brand_id?:         string;
  category_id?:      string;
  include_inactive?: boolean;
}
export interface ContactSearchRow {
  id:           string;
  type:         string;
  name:         string;
  name_ar:      string | null;
  phone:        string | null;
  email:        string | null;
  tax_id:       string | null;
  credit_limit: number;
  match_rank:   number;
}
export interface ContactSearchInput {
  company_id: string;
  q?:         string;
  type?:      'customer' | 'supplier' | null;
  limit?:     number;
}

export interface ProductsAPI {
  /** phase222 — are the part number / SKU rules on for this company? */
  partRulesOn(): Promise<boolean>;
  /** phase222 — existing items with this SKU, or with one of these numbers on this brand. */
  checkPart(input: { sku: string; brand_id: string | null; numbers: string[]; exclude_id?: string }): Promise<PartMatch[]>;
  /** Every product's identifiers (sku / oe_number / barcode), for duplicate
   *  detection while a product form is open. */
  listIdentities(company_id: string): Promise<ProductIdentityRow[]>;
  list(company_id: string): Promise<ProductRow[]>;
  search(company_id: string, query: string): Promise<ProductRow[]>;
  /**
   * SmartEntitySearch backend — server-side trigram-ranked search.
   * Returns inline display columns (sku, name, brand, oe, price) so the
   * dropdown can render the rich list without N+1 queries.
   * Hard-capped at 100 rows/query — designed for 100k+ catalogs.
   */
  smartSearch(input: ProductSearchInput): Promise<ProductSearchRow[]>;
  listByModel(company_id: string, model_id: string, year?: number): Promise<ProductRow[]>;
  /** Phase 32 — cascading fitment search: products whose compatibility covers the chosen vehicle (model/generation/variant + optional year). */
  listByVehicle(company_id: string, opts: { model_id: string; generation_id?: string | null; variant_id?: string | null; year?: number | null }): Promise<ProductRow[]>;
  getById(id: string): Promise<ProductRow | null>;
  create(row: ProductInsert): Promise<ProductRow>;
  update(id: string, row: ProductUpdate): Promise<void>;
  remove(id: string): Promise<void>;
  uploadImage(company_id: string, product_id: string, file: File): Promise<string>;
  listCompatibility(product_id: string): Promise<ProductCompatibilityRow[]>;
  addCompatibility(row: ProductCompatibilityInsert): Promise<ProductCompatibilityRow>;
  removeCompatibility(id: string): Promise<void>;
  listSupplierCodes(product_id: string): Promise<ProductSupplierCodeRow[]>;
  upsertSupplierCode(row: ProductSupplierCodeInsert): Promise<void>;
  removeSupplierCode(id: string): Promise<void>;
  listPriceOverrides(product_id: string): Promise<ProductPriceLevelRow[]>;
  upsertPriceOverride(row: ProductPriceLevelInsert): Promise<void>;
  removePriceOverride(id: string): Promise<void>;
}

// ── Geography API (Phase 16 — regions for sales analysis) ──────────────────
export interface GeographicRegion {
  id:           string;
  company_id:   string | null;   // null = system row, visible to all tenants
  country_code: string;
  region_name:  string;
  region_type:  string;
  is_system:    boolean;
  is_active:    boolean;
}
export interface GeographyAPI {
  /** System + this company's regions for a country (active only, name-sorted). */
  listRegions(company_id: string, country_code: string): Promise<GeographicRegion[]>;
  /** Create a tenant region (is_system=false). */
  createRegion(company_id: string, input: { country_code: string; region_name: string; region_type?: string }): Promise<GeographicRegion>;
  /** System + this company's areas inside a region (active only, name-sorted). */
  listAreas(company_id: string, region_id: string): Promise<GeographicArea[]>;
  /** Create a tenant area inside a region. */
  createArea(company_id: string, input: { region_id: string; area_name: string }): Promise<GeographicArea>;
  /** Where every contact is (country, region, area, city): the location report groups by it. */
  contactPlaces(company_id: string): Promise<import('@/lib/location-report').ContactPlace[]>;
}
export interface GeographicArea {
  id:         string;
  company_id: string | null;
  region_id:  string;
  area_name:  string;
  is_system:  boolean;
  is_active:  boolean;
}

// ── Exchange Rates API (Phase 17 — multi-currency foundation) ──────────────
// ── Platform Admin (owner-only, cross-tenant) ─────────────────────────────
export interface AdminDashboard {
  total_companies:    number;
  active_companies:   number;
  new_registrations:  number;
  total_users:        number;
  total_invoices:     number;
  total_products:     number;
  database_bytes:     number;
  storage_bytes:      number;
  failed_logins_30d:  number;
  subscription_status: string | null;
  error_logs_count:    number | null;
  support_tickets_open: number | null;
  recent_companies:   { id: string; name: string; created_at: string; users: number }[];
  generated_at:       string;
}
// phase141 — platform-owner insights.
export interface AdminOverview {
  days: number;
  kpis: {
    signups_total: number; signups_today: number; signups_7d: number; signups_period: number; signups_prev_period: number;
    active_7d: number; no_company: number; unverified: number;
    companies_total: number; companies_period: number; companies_active_30d: number; companies_not_configured: number;
  };
  series: { day: string; signups: number; companies: number }[];
  funnel: { signed_up: number; verified: number; in_company: number; configured: number; active_30d: number; paying: number };
  countries: { code: string; n: number }[];
  industries: { key: string; n: number }[];
  plans: { trialing: number; paying: number; complimentary: number; at_risk: number; ended: number; none: number };
  generated_at: string;
}
export type AdminUserFilter = 'all' | 'new_7d' | 'no_company' | 'unverified' | 'active_7d' | 'inactive_30d';
export interface AdminUserRow {
  id: string; email: string; full_name: string; created_at: string; last_seen_at: string | null; verified: boolean;
  provider: string; company_id: string | null; company_name: string | null; role: string | null; is_active: boolean;
}
export type AdminCompanyFilter = 'all' | 'new_30d' | 'active_30d' | 'dormant' | 'trial' | 'paying' | 'not_configured';
export interface AdminCompanyRow {
  id: string; name: string; country_code: string | null; created_at: string; users: number; last_activity: string | null;
  primary_activity_key: string | null; configured: boolean; sub_status: string | null; provider: string | null;
  grandfathered: boolean; trial_end: string | null;
}
export interface AdminPage<T> { total: number; rows: T[] }
export interface AdminCompanyDetail {
  company: { id: string; name: string; country_code: string | null; currency: string | null; created_at: string };
  users: { email: string; full_name: string; role: string | null; last_seen_at: string | null; is_active: boolean }[];
  counts: { invoices: number; bills: number; products: number; contacts: number; journal_entries: number };
  last_activity: string | null;
  config: { activities: string[]; primary: string; modules: string[] } | null;
  subscription: { status: string; provider: string; cycle: string | null; trial_end: string | null; next_billing_date: string | null; grandfathered: boolean } | null;
}
export interface AdminSignup { id: string; email: string; full_name: string; created_at: string }

// phase142 — Control Center.
export interface AdminBilling { configured: boolean; provider: string | null }
export interface AdminOverviewRange extends Omit<AdminOverview, 'kpis' | 'days'> {
  from: string; to: string; days: number; billing: AdminBilling;
  kpis: {
    signups_total: number; signups_range: number; signups_prev_range: number; signups_today: number;
    active_7d: number; no_company: number; unverified: number;
    companies_total: number; companies_range: number; companies_prev_range: number;
    companies_active_30d: number; companies_not_configured: number;
  };
}
export type AdminBusinessFilter = 'all' | 'active_30d' | 'dormant' | 'trial' | 'paying' | 'not_configured';
export type AdminBusinessSort = 'name' | 'created_at' | 'users' | 'last_activity' | 'country_code';
export interface AdminBusinessRow extends AdminCompanyRow { owner_name: string | null }
export interface AdminBusinessesQuery {
  search?: string; filter?: AdminBusinessFilter; country?: string | null; activities?: string[] | null;
  from?: string | null; to?: string | null; sort?: AdminBusinessSort; dir?: 'asc' | 'desc'; limit?: number; offset?: number;
}
export interface AdminBusinessesPage extends AdminPage<AdminBusinessRow> {
  summary: { total: number; active_30d: number; dormant: number; not_configured: number; trialing: number; countries: string[] };
}
export interface AdminBusinessDetail {
  company: { id: string; name: string; country_code: string | null; currency: string | null; created_at: string; legal_form: string | null; city: string | null };
  owner: { name: string; email: string; last_seen_at: string | null; provider: string } | null;
  members: { name: string; email_masked: string; role: string | null; last_seen_at: string | null; is_active: boolean; is_owner: boolean }[];
  counts: { users: number; invoices: number; quotes: number; bills: number; payments: number; products: number; contacts: number; journal_entries: number };
  storage_bytes: number | null;
  last_activity: string | null;
  activity: { month: string; journal_entries: number; invoices: number }[];
  config: { activities: string[]; primary: string; modules: string[]; configured_at: string } | null;
  subscription: { status: string; provider: string; cycle: string | null; trial_end: string | null; next_billing_date: string | null; grandfathered: boolean } | null;
  billing: { configured: boolean };
}

export interface ExchangeRate {
  id:            string;
  company_id:    string;
  from_currency: string;
  to_currency:   string;
  exchange_rate: number;
  effective_date: string;
  created_at?:   string;
}
export interface ExchangeRatesAPI {
  list(company_id: string): Promise<ExchangeRate[]>;
  upsert(company_id: string, input: { from_currency: string; to_currency: string; exchange_rate: number; effective_date: string }): Promise<ExchangeRate>;
  remove(id: string): Promise<void>;
  /** Latest rate from→to effective on/before `onDate`; 1 when from===to or none. */
  getRate(company_id: string, from: string, to: string, onDate: string): Promise<number>;
}

export interface ContactsAPI {
  /**
   * Every contact's identifiers, across BOTH customers and suppliers.
   * Un-filtered by type on purpose: a customer sharing a supplier's mobile
   * is exactly the collision worth knowing about, and a type-filtered list
   * would never see it.
   */
  listIdentities(company_id: string): Promise<ContactIdentityRow[]>;
  list(company_id: string, type?: 'customer' | 'supplier' | 'both' | null): Promise<ContactRow[]>;
  getById(id: string): Promise<ContactRow | null>;
  create(row: ContactInsert): Promise<ContactRow>;
  update(id: string, row: ContactUpdate): Promise<void>;
  remove(id: string): Promise<void>;
  /**
   * SmartEntitySearch backend — server-side ranked search on name/phone/
   * tax_id/email. Returns columns the customer/supplier pickers display.
   * Hard-capped at 100 rows/query.
   */
  smartSearch(input: ContactSearchInput): Promise<ContactSearchRow[]>;
  /**
   * Net advance balance held for this contact, as of TODAY, derived from the
   * GL. Positive = the customer has credit on file (we owe them money / they
   * paid in advance). Pulls SUM(credit - debit) on the contact-advance
   * account (2400 for customers, 1400 for suppliers).
   *
   * @param account_code '2400' for customer advances, '1400' for vendor
   *   advances. Defaults to '2400'.
   */
  getAdvanceBalance(
    company_id: string,
    contact_id: string,
    account_code?: '2400' | '1400' | '1200' | '2100',
  ): Promise<number>;
  /**
   * phase217 — what the customer owes (1200 less unused advances, from the
   * ledger) against their credit limit, leaving one invoice out.
   */
  getCreditStatus(contact_id: string, except_invoice_id?: string): Promise<CustomerCreditStatus | null>;
}

export interface CustomerCreditStatus {
  mode: 'warn' | 'block';
  credit_limit: number;
  owed: number;
  /** The signed-in user may confirm over the limit (company admins). */
  can_override: boolean;
}

export interface PriceLevelsAPI {
  list(company_id: string): Promise<PriceLevelRow[]>;
  create(row: PriceLevelInsert): Promise<PriceLevelRow>;
  update(id: string, row: PriceLevelUpdate): Promise<void>;
  remove(id: string): Promise<void>;
}

// ── Phase 3 types ─────────────────────────────────────────────────────────────
export type JournalEntryRow = Tables['journal_entries']['Row'] & {
  /** listJEs only — who / reference / note of the source document (doc-details). */
  details?: string | null;
};
export type GeneralLedgerRow = Tables['general_ledger']['Row'];
export type StockLedgerRow = Tables['stock_ledger']['Row'];
export type AuditLogRow = Tables['audit_logs']['Row'];
export type StockLedgerInsert = Omit<Tables['stock_ledger']['Insert'], 'id' | 'created_at'>;

export interface JELine {
  account_code: string;
  debit: number;
  credit: number;
  description?: string;
  contact_id?: string;
}

export interface JEPayload {
  source_type: string;
  description?: string;
  date?: string;       // ISO date, defaults to today
  source_id?: string;
  currency?: string;
  exchange_rate?: number;
  lines: JELine[];
}

export interface JEPostResult {
  journal_entry_id: string;
  entry_number: string;
}

export interface TrialBalanceLine {
  account_code: string;
  account_name: string;
  account_type: string;
  debit: number;
  credit: number;
}

export interface TrialBalance {
  lines: TrialBalanceLine[];
  total_debit: number;
  total_credit: number;
  as_of_date: string;
}

export interface LedgerEntry {
  id: string;
  /** The journal entry this GL line belongs to — drill-down target for the entry number. */
  journal_entry_id: string | null;
  date: string;
  entry_number: string;
  description: string;
  debit: number;
  credit: number;
  running_balance: number;
  /** Line-level related_doc_type (falls back to the JE's source_type). */
  source_type: string;
  /** Id of the source document (invoice / bill / payment / …), if any. */
  source_id: string | null;
  /** Human document number ("INV-1002", "BILL-1003") resolved from source_id. */
  source_number: string | null;
  /** Who / reference / note from the source document (src/data/doc-details.ts); null when none. */
  details?: string | null;
  /** Non-null when this JE was subsequently voided by another JE. */
  reversed_by_id: string | null;
  /** Non-null when this JE IS the reversal of another JE. */
  reversal_of_id: string | null;
}

export interface StockBalance {
  product_id: string;
  warehouse_id: string;
  quantity: number;
  unit_cost: number;       // current MAC
  total_value: number;
}

export interface StockMovementPayload {
  product_id: string;
  warehouse_id: string;
  company_id: string;
  date: string;
  type: string;
  direction: 1 | -1;
  quantity: number;
  unit_cost: number;
  related_doc_type?: string;
  related_doc_id?: string;
  notes?: string;
}

// ── Phase 3 APIs ──────────────────────────────────────────────────────────────

export interface CoaAPI {
  list(company_id: string): Promise<CoaRow[]>;
  create(row: CoaInsert): Promise<CoaRow>;
  /** Phase 14.10 — edit an existing CoA row. System accounts allow name +
   *  name_ar + parent_id changes only; code/type/sub_type/is_system are
   *  locked client-side (the column itself is updatable so customizing
   *  isn't impossible, just guarded). For non-system rows everything is
   *  fair game. */
  update(id: string, row: CoaUpdate): Promise<CoaRow>;
  /** Phase 14.10 — soft-delete (sets is_active=false). Refuses to
   *  deactivate system accounts. Refuses if the account has ANY GL
   *  history (would orphan past JEs visually). */
  deactivate(id: string): Promise<void>;
  /** Re-activate a previously deactivated account. */
  activate(id: string): Promise<void>;
  /** Phase 14.14p — atomic CoA + (optional) bank_accounts insert. Replaces
   *  the Phase 14.13d two-call pattern so a failed bank insert no longer
   *  leaves an orphan CoA row. Pass `bank: null` for a CoA-only create. */
  createWithOptionalBank(input: CreateCoaWithBankInput): Promise<CreateCoaWithBankResult>;
}

export interface CreateCoaWithBankInput {
  coa: CoaInsert;
  bank: {
    account_type:    string;
    name?:           string | null;
    name_ar?:        string | null;
    account_number?: string | null;
    bank_name?:      string | null;
    iban?:           string | null;
    swift_code?:     string | null;
    branch?:         string | null;
    currency?:       string | null;
    is_active?:      boolean;
    is_default?:     boolean;
    opening_balance?: number;
  } | null;
}
export interface CreateCoaWithBankResult {
  coa_id:  string;
  bank_id: string | null;
}

export interface AccountingAPI {
  postJE(payload: JEPayload): Promise<JEPostResult>;
  reverseJE(je_id: string, description?: string): Promise<JEPostResult>;
  listJEs(company_id: string, limit?: number): Promise<JournalEntryRow[]>;
  getJEById(id: string): Promise<JournalEntryRow | null>;
  getGLLines(je_id: string): Promise<GeneralLedgerRow[]>;
  getTrialBalance(company_id: string, as_of_date: string): Promise<TrialBalance>;
  getLedgerEntries(company_id: string, account_code: string, from: string, to: string): Promise<LedgerEntry[]>;
  setPeriodLock(company_id: string, lock_date: string | null): Promise<void>;

  // ── AC-1.2: Year-End Close ──────────────────────────────────────────────
  /**
   * The earliest fiscal year that is ready to close (ended, not yet closed,
   * with every prior year already closed). null = nothing to close (no ended
   * activity yet, or every ended year is already closed). Read-only.
   */
  getNextCloseableFiscalYear(company_id: string): Promise<number | null>;
  /**
   * Read-only preview of what closing `fiscal_year` would do. Reuses the P&L
   * aggregation (which already excludes prior close entries) so the numbers
   * match the Profit & Loss report to the cent. Posts nothing.
   */
  previewYearEndClose(company_id: string, fiscal_year: number): Promise<YearEndClosePreview>;
  /** Every fiscal-year-close lifecycle row for the company, newest year first. */
  listFiscalYearCloses(company_id: string): Promise<FiscalYearClose[]>;
  /** Posts the closing journal entry and locks the period (RPC close_fiscal_year). */
  closeFiscalYear(fiscal_year: number): Promise<YearEndCloseResult>;
  /** Reverses the closing entry and rolls the lock back (RPC reopen_fiscal_year). LIFO only. */
  reopenFiscalYear(fiscal_year: number): Promise<YearEndReopenResult>;

  // ── AC-3: VAT/GST filing register ────────────────────────────────────────
  /** Every tax-filing lifecycle row for the company, newest period first. */
  listTaxFilings(company_id: string): Promise<TaxFiling[]>;
  /** Snapshots the computed return and locks the period (RPC file_tax_return). Posts no JE. */
  fileTaxReturn(input: FileTaxReturnInput): Promise<TaxFileResult>;
  /** Rolls the lock back and re-opens the period (RPC reopen_tax_return). LIFO only. */
  reopenTaxReturn(filing_id: string): Promise<TaxReopenResult>;
}

/** Payload for fileTaxReturn — the client passes the computed return snapshot. */
export interface FileTaxReturnInput {
  jurisdiction: TaxJurisdiction;
  period_type: FilingFrequency;
  period_start: string;
  period_end: string;
  output_tax: number;
  input_tax: number;
  net_payable: number;
  boxes: unknown;
  reconciliation: unknown;
  reference?: string | null;
}

export interface StockLedgerAPI {
  postMovement(payload: StockMovementPayload): Promise<StockLedgerRow>;
  getBalance(company_id: string, product_id: string, warehouse_id: string): Promise<StockBalance>;
  getMAC(company_id: string, product_id: string): Promise<number>;
  getLedger(company_id: string, product_id: string, warehouse_id?: string): Promise<StockLedgerRow[]>;
  /**
   * Current on-hand quantity + MAC per product (summed across all warehouses).
   * Used by editor grids that need live "Available Stock" + "Margin %"
   * without N round trips. Sum-based (direction × quantity) so it's
   * correct even with reversal rows.
   */
  getCurrentStockMap(company_id: string): Promise<Record<string, { qty: number; mac: number }>>;
  /**
   * Phase 12.28 — wizard helper. Posts a one-shot 'opening_balance' row
   * to stock_ledger AND the balancing JE (Dr 1300 / Cr 3200). Rejects if
   * any prior stock_ledger row exists for this product+warehouse, since
   * opening stock is a one-time migration event — for subsequent
   * adjustments use the Inventory Adjustment flow instead.
   */
  postOpeningStock(input: {
    product_id: string;
    warehouse_id: string;
    quantity: number;
    unit_cost: number;
    date?: string;
  }): Promise<{ stock_ledger_id: string; journal_entry_id: string; entry_number: string; total_value: number }>;
  /**
   * Phase 14.15 — list all opening-stock rows posted via post_opening_stock.
   * Used by the Opening Inventory wizard to show "already posted" items.
   */
  listOpeningStock(company_id: string): Promise<Array<{
    stock_ledger_id: string;
    product_id:      string;
    sku:             string;
    product_name:    string;
    warehouse_id:    string;
    warehouse_name:  string;
    quantity:        number;
    unit_cost:       number;
    total_cost:      number;
    date:            string;
  }>>;
  /**
   * Phase 14.16b — void an opening stock entry.
   * Reverses the GL JE and hard-deletes the stock_ledger row,
   * clearing the one-shot guard so the product can be re-posted.
   */
  voidOpeningStock(stock_ledger_id: string): Promise<void>;
}

// ── Phase 4 row types ─────────────────────────────────────────────────────────
export type InvoiceRow = Tables['invoices']['Row'] & InvoiceEInvoiceFields;
export type InvoiceItemRow = Tables['invoice_items']['Row'] & InvoiceItemEInvoiceFields & PackLineFields;
export type SalesQuoteRow = Tables['sales_quotes']['Row'];
export type SalesQuoteItemRow = Tables['sales_quote_items']['Row'] & PackLineFields;
export type SalesOrderRow = Tables['sales_orders']['Row'];
export type SalesOrderItemRow = Tables['sales_order_items']['Row'] & PackLineFields;
export type DeliveryNoteRow = Tables['delivery_notes']['Row'];
export type DeliveryNoteItemRow = Tables['delivery_note_items']['Row'] & PackLineFields;
export type PaymentRow = Tables['payments']['Row'];
export type PaymentAllocationRow = Tables['payment_allocations']['Row'];

// Phase 4 insert / update types
export type InvoiceInsert = Omit<Tables['invoices']['Insert'], 'id' | 'created_at' | 'updated_at'> & InvoiceEInvoiceFields;
export type InvoiceUpdate = Tables['invoices']['Update'] & InvoiceEInvoiceFields;
export type InvoiceItemInsert = Omit<Tables['invoice_items']['Insert'], 'id' | 'created_at'> & InvoiceItemEInvoiceFields & PackLineFields;
export type SalesQuoteInsert = Omit<Tables['sales_quotes']['Insert'], 'id' | 'created_at' | 'updated_at'>;
export type SalesQuoteUpdate = Tables['sales_quotes']['Update'];
export type SalesQuoteItemInsert = Omit<Tables['sales_quote_items']['Insert'], 'id' | 'created_at'> & PackLineFields;
export type PaymentInsert = Omit<Tables['payments']['Insert'], 'id' | 'created_at' | 'updated_at'>;
export type PaymentUpdate = Tables['payments']['Update'];
export type PaymentAllocationInsert = Omit<Tables['payment_allocations']['Insert'], 'id' | 'created_at'>;

// Phase 4 RPC result types
export interface InvoiceConfirmResult {
  invoice_id: string;
  invoice_number: string;
  je_id: string;
  entry_number: string;
}

export interface PaymentConfirmResult {
  payment_id: string;
  payment_number: string;
  je_id: string;
  entry_number: string;
}

/** Cheque details captured when confirming a payment as a PDC. */
export interface PdcChequeInput {
  cheque_number: string;
  bank_name: string;
  /** Cheque due date (ISO yyyy-mm-dd) — when it can be deposited/cleared. */
  due_date: string;
}

export interface ConfirmPdcResult {
  payment_id: string;
  payment_number: string;
  pdc_id: string;
  pdc_number: string;
  je_id: string;
  entry_number: string;
}

export interface ApplyAdvanceResult {
  je_id: string;
  entry_number: string;
  payment_id: string;
  invoice_id: string;
  amount: number;
}

/** phase227 — money a contact has with us that can settle their documents:
 *  a confirmed advance / overpayment with something left. Refunds never count. */
export interface CreditSource {
  id: string;
  payment_number: string;
  date: string;
  currency: string;
  amount: number;
  /** amount − what is already applied from it */
  money_left: number;
}

export interface CreditApplyLine {
  doc_id: string;
  amount: number;
}

export interface CreditApplyResult {
  documents: number;
  pieces: number;
  amount: number;
}

export interface CreditsAPI {
  /** Oldest first, only those with money left. */
  listSources(company_id: string, contact_id: string, side: 'customer' | 'vendor'): Promise<CreditSource[]>;
  /** All lines in one step, or none. Draws on the advances oldest first, or
   *  only on payment_ids when given. Posting is the existing apply engine. */
  apply(side: 'customer' | 'vendor', contact_id: string, lines: CreditApplyLine[], payment_ids?: string[] | null): Promise<CreditApplyResult>;
}

// Phase 4 report types
export interface ProfitAndLossLine {
  account_code: string;
  account_name: string;
  /** 'income' | 'expense' (DB type column) */
  account_type: string;
  /** 'direct' | 'indirect' | null — drives Gross Profit grouping */
  sub_type: string | null;
  amount: number;
}

export interface ProfitAndLoss {
  period_start: string;
  period_end: string;
  /** Direct income (Sales), shown above Gross Profit */
  revenue: number;
  /** Direct expense (COGS), shown above Gross Profit */
  cogs: number;
  /** = revenue − cogs */
  gross_profit: number;
  /** Indirect income (Other Income), shown below Gross Profit */
  other_income: number;
  /** Indirect expense (Operating expenses), shown below Gross Profit */
  operating_expenses: number;
  /** = gross_profit + other_income − operating_expenses */
  net_profit: number;
  lines: ProfitAndLossLine[];
}

// ── AC-1.2: Year-End Close ────────────────────────────────────────────────────
/** A row of the fiscal_year_closes lifecycle table (phase56 migration). */
export interface FiscalYearClose {
  id: string;
  company_id: string;
  fiscal_year: number;
  fiscal_year_start: string;
  fiscal_year_end: string;
  status: 'draft' | 'closed' | 'reopened';
  je_id: string | null;
  net_income: number;
  retained_earnings_code: string;
  prior_lock_date: string | null;
  created_at: string | null;
  created_by: string | null;
  closed_at: string | null;
  closed_by: string | null;
  reopened_at: string | null;
  reopened_by: string | null;
  updated_at: string | null;
}

/** One leg of the previewed closing journal entry. */
export interface YearEndCloseLine {
  account_code: string;
  account_name: string;
  /** 'income' | 'expense' | 'equity' (the Retained Earnings leg) */
  account_type: string;
  debit: number;
  credit: number;
}

/** Read-only projection of a year-end close (no posting). */
export interface YearEndClosePreview {
  fiscal_year: number;
  fiscal_year_start: string;
  fiscal_year_end: string;
  total_income: number;
  total_expenses: number;
  /** = total_income − total_expenses; matches P&L net profit. */
  net_income: number;
  income_account_count: number;
  expense_account_count: number;
  /** income legs + expense legs + Retained Earnings leg (0 when no activity). */
  journal_line_count: number;
  retained_earnings_code: string;
  /** null when the RE account (3100) is not in the Chart of Accounts. */
  retained_earnings_name: string | null;
  /** The period lock date after the close = GREATEST(current lock, fy_end). */
  period_lock_after: string;
  current_lock_date: string | null;
  /** false when the year has no income/expense activity — closing posts no JE. */
  has_activity: boolean;
  /** The closing entry legs (income/expense zeroing + the RE leg), balanced. */
  lines: YearEndCloseLine[];
}

/** Result of close_fiscal_year(). */
export interface YearEndCloseResult {
  fiscal_year: number;
  status: string;
  net_income: number;
  journal_entry_id: string | null;
  entry_number: string | null;
  fiscal_year_end: string;
}

/** Result of reopen_fiscal_year(). */
export interface YearEndReopenResult {
  fiscal_year: number;
  status: string;
  reversal: unknown;
}

export interface BalanceSheetLine {
  account_code: string;
  account_name: string;
  /** 'asset' | 'liability' | 'equity' (DB type column) */
  account_type: string;
  /** asset/liability: 'current' | 'fixed' | 'long_term' | null. equity: free-text tag or null. */
  sub_type: string | null;
  balance: number;
}

export interface BalanceSheet {
  as_of_date: string;
  /** Sum of asset rows where sub_type='current' (or null — null defaults to current) */
  current_assets: number;
  /** Sum of asset rows where sub_type='fixed' */
  fixed_assets: number;
  total_assets: number;
  /** Sum of liability rows where sub_type='current' (null defaults to current) */
  current_liabilities: number;
  /** Sum of liability rows where sub_type='long_term' */
  long_term_liabilities: number;
  total_liabilities: number;
  total_equity: number;
  /** = current_assets − current_liabilities */
  working_capital: number;
  lines: BalanceSheetLine[];
}

export interface ARAgingBucket {
  contact_id: string;
  contact_name: string;
  current: number;
  days_31_60: number;
  days_61_90: number;
  over_90: number;
  total: number;
  /** The part of total that is past its due date, by any number of days; before credits. */
  overdue: number;
  /**
   * Unallocated payment sitting in 2400 Customer Advances for this contact.
   * Positive = customer has paid in advance / overpaid. Net amount the
   * customer actually owes = total - advance_credit (can be negative if
   * the customer has credit on file).
   */
  advance_credit: number;
  /**
   * Phase 94 - the part of this customer's confirmed credit notes that is
   * still owed to them: face value less anything refunded in cash and less
   * anything already applied to another document. A refunded credit note
   * contributes 0, because the refund debited 1200 straight back.
   *
   * Kept out of the aging buckets on purpose. A credit note is not an
   * overdue receivable, so ageing it by 30/60/90 would be meaningless; it
   * belongs in the net position instead.
   */
  credit_note_credit: number;
  /**
   * phase213 (RPT-06) — cheques received from this customer that were
   * recorded on their own (not through a receipt): paid on account, like an
   * advance, until applied. Kept out of the aging buckets.
   */
  cheque_credit: number;
  /** total - advance_credit - credit_note_credit - cheque_credit. Negative means we owe them. */
  net_due: number;
}

/**
 * Per-contact breakdown of a control GL account (1200, 2100, 2400, 1400, …).
 * Used by the Trial Balance and Balance Sheet drill-downs so the user can
 * see WHICH customers / suppliers make up the balance on a control account.
 */
export interface ControlAccountContactLine {
  contact_id: string | null;
  contact_name: string;     // 'No contact' for rows without contact_id
  debit: number;
  credit: number;
  balance: number;          // debit - credit
}

export interface ARAgingReport {
  as_of_date: string;
  buckets: ARAgingBucket[];
  total_current: number;
  total_31_60: number;
  total_61_90: number;
  total_over_90: number;
  grand_total: number;
}

export interface CustomerStatementLine {
  date: string;
  doc_type: string;
  doc_number: string;
  /** The source document's own number (INV-…, PAY-…); null for a plain journal.
   *  What a customer or supplier sees: doc_number is the internal journal number. */
  document_number?: string | null;
  /** Source document UUID for drill-down (null for plain manual JEs). */
  doc_id?: string | null;
  debit: number;
  credit: number;
  balance: number;
  /** Phase 12.52 — source_type from the underlying journal_entries row
   *  (e.g. 'sales_invoice', 'sales_invoice_void', 'sales_payment',
   *  'customer_advance', 'manual'). Lets the UI render a clearer
   *  document label than the raw related_doc_type. */
  source_type?: string;
  /** Reference and note from the source document (doc-details); null when none. */
  details?: string | null;
  /** True when the JE has been reversed by a later entry (void / edit). */
  is_reversed?: boolean;
  /** True when the JE itself IS a reversal of an earlier entry. */
  is_reversal?: boolean;
  /** Phase 12.54 — GL account this line hit ('1200' AR or '2400' Customer
   *  Advances). Statement queries both so overpayments show up as their
   *  own row with the correct label. */
  account_code?: string;
}

export interface CustomerStatement {
  contact_id: string;
  contact_name: string;
  from_date: string;
  to_date: string;
  opening_balance: number;
  lines: CustomerStatementLine[];
  closing_balance: number;
}

export interface StockValuationLine {
  product_id: string;
  /** The product's base unit (to show the quantity in packs). */
  unit_id: string | null;
  product_code: string;
  product_name: string;
  warehouse_id: string;
  warehouse_name: string;
  quantity: number;
  unit_cost: number;
  total_value: number;
}

export interface StockValuationReport {
  as_of_date: string;
  lines: StockValuationLine[];
  total_value: number;
}

// ── Phase 4 APIs ──────────────────────────────────────────────────────────────

/** Invoice + computed outstanding (total_amount minus sum of payment_allocations) */
export interface OpenInvoice extends InvoiceRow {
  outstanding: number;
}

export interface InvoicesAPI {
  list(company_id: string, status?: string): Promise<InvoiceRow[]>;
  getById(id: string): Promise<InvoiceRow | null>;
  getItems(invoice_id: string): Promise<InvoiceItemRow[]>;
  create(row: InvoiceInsert, items: InvoiceItemInsert[]): Promise<InvoiceRow>;
  update(id: string, row: InvoiceUpdate, items: InvoiceItemInsert[]): Promise<void>;
  confirm(invoice_id: string): Promise<InvoiceConfirmResult>;
  void(invoice_id: string, reason?: string): Promise<void>;
  edit(invoice_id: string): Promise<void>;
  /** phase159 — edit a CONFIRMED invoice in one step: header, lines and the
   *  re-post together, or nothing. */
  saveEdit(invoice_id: string, row: InvoiceUpdate, items: InvoiceItemInsert[]): Promise<void>;
  /** phase172 — UAE e-invoice transaction flags (BTAE-02). Never affects the books. */
  setTransactionFlags(invoice_id: string, flags: string): Promise<void>;
  /** Hard-delete a DRAFT invoice (and its items). Refuses if not draft —
   *  confirmed invoices must be voided, never deleted. */
  deleteDraft(invoice_id: string): Promise<void>;
  getNextNumber(company_id: string): Promise<string>;
  /**
   * Returns confirmed invoices for a customer that still have a positive
   * outstanding balance (total_amount > sum of payment_allocations applied).
   * Sorted by date ascending (oldest first) so callers can apply FIFO.
   */
  listOpenForContact(company_id: string, contact_id: string): Promise<OpenInvoice[]>;
}

// ── AC-4C — e-invoice document register (persistence for the AC-4B payloads) ──
/** phase198 adds 'pint_om_ubl' (Oman). */
export type EInvoiceFormat = 'india_gst_json' | 'pint_ae_ubl' | 'pint_om_ubl';
export type EInvoiceJurisdiction = 'AE_VAT' | 'IN_GST' | 'OM_VAT';
/** phase174 adds 'sending' (with the provider, locked) and 'rejected' (by the provider, unlocked). */
export type EInvoiceStatus = 'generated' | 'sending' | 'submitted' | 'rejected' | 'cancelled' | 'superseded';
export interface EInvoiceDocumentRow {
  id: string;
  company_id: string;
  /** Exactly one of invoice_id / credit_note_id is set (phase173). */
  invoice_id: string | null;
  credit_note_id?: string | null;
  jurisdiction: EInvoiceJurisdiction;
  format: EInvoiceFormat;
  status: EInvoiceStatus;
  payload: string;
  content_hash: string;
  irn: string | null;
  ack_no: string | null;
  ack_date: string | null;
  qr_data: string | null;
  reference_number: string | null;
  error_message: string | null;
  // phase174 — provider connector
  provider?: string | null;
  provider_message_id?: string | null;
  send_attempts?: number;
  last_send_at?: string | null;
  generated_at: string;            generated_by: string | null;
  submitted_at: string | null;     submitted_by: string | null;
  cancelled_at: string | null;     cancelled_by: string | null;   cancel_reason: string | null;
  created_at: string;              updated_at: string;
}
export interface RecordEInvoiceInput {
  invoice_id: string;
  format: EInvoiceFormat;
  jurisdiction: EInvoiceJurisdiction;
  payload: string;                 // the serialized AC-4B payload; the adapter hashes it
}
/** phase174 — what POST /api/einvoice/send answers. */
export interface EInvoiceSendResult {
  status: 'submitted' | 'rejected' | 'sending' | 'not_claimed';
  reference?: string;
  error?: string;
}
/** phase174 — the company's e-invoicing service provider (the API key never leaves the server). */
export type EInvoiceProviderId = 'mock';
export interface EInvoiceProviderAccount {
  company_id: string;
  provider: EInvoiceProviderId;
  environment: 'sandbox' | 'production';
  participant_id: string | null;
  status: 'connected' | 'disconnected';
  connected_at: string;
}
export interface EInvoiceProvidersAPI {
  get(): Promise<EInvoiceProviderAccount | null>;
  connect(input: { provider: EInvoiceProviderId; environment: 'sandbox' | 'production'; api_key?: string | null; participant_id?: string | null }): Promise<void>;
  disconnect(): Promise<void>;
}
/** phase202 — India e-way bill: transport details + the number the portal gave. */
export interface EwayBillRow {
  id: string; company_id: string; invoice_id: string;
  status: 'draft' | 'generated' | 'cancelled';
  trans_mode: 1 | 2 | 3 | 4; distance_km: number;
  transporter_id: string | null; transporter_name: string | null;
  trans_doc_no: string | null; trans_doc_date: string | null;
  vehicle_no: string | null; vehicle_type: 'R' | 'O';
  payload: unknown | null;
  ewb_number: string | null; ewb_date: string | null; valid_until: string | null;
  created_at: string; updated_at: string;
}
export type EwayBillTransportInput = Pick<EwayBillRow,
  'trans_mode' | 'distance_km' | 'transporter_id' | 'transporter_name' | 'trans_doc_no' | 'trans_doc_date' | 'vehicle_no' | 'vehicle_type'>;
export interface EwayBillsAPI {
  /** The live (not cancelled) e-way bill of an invoice, if any. */
  getForInvoice(invoice_id: string): Promise<EwayBillRow | null>;
  /** Save the transport details and the file built (insert or update the live row). */
  saveDraft(input: { company_id: string; invoice_id: string; id?: string | null; transport: EwayBillTransportInput; payload: unknown }): Promise<EwayBillRow>;
  /** Record the number the portal gave. */
  markGenerated(id: string, input: { ewb_number: string; ewb_date: string; valid_until: string | null }): Promise<EwayBillRow>;
  cancel(id: string): Promise<void>;
}
/** phase195 (ZATCA Z3) — the company's ZATCA connection; keys and secrets never leave the server. */
export type ZatcaEnvironment = 'sandbox' | 'simulation' | 'production';
export interface ZatcaCheckResult {
  kind: 'standard' | 'simplified';
  doc_type: 'invoice' | 'credit_note' | 'debit_note';
  status: string | null;
  passed: boolean;
  errors: string[];
  warnings: string[];
}
export interface ZatcaDevice {
  environment: ZatcaEnvironment;
  status: 'not_onboarded' | 'compliance' | 'onboarded' | 'revoked';
  invoice_counter: number;
  certificate_expires_at: string | null;
  onboarded_at: string | null;
  checks: ZatcaCheckResult[] | null;
  last_error: string | null;
  last_attempt_at: string | null;
  auto_retry: boolean;   // phase196 — the company's retry choice
}
export interface ZatcaOnboardResult {
  status: 'onboarded';
  environment: ZatcaEnvironment;
  expires_at: string | null;
  checks: ZatcaCheckResult[];
}
/** phase196 (Z4) — what POST /api/zatca/send answers. */
export interface ZatcaSendResult {
  status: 'cleared' | 'reported' | 'rejected' | 'waiting' | 'already_done' | 'invalid';
  zatca_status?: string | null;
  errors?: string[];
  warnings?: string[];
  issues?: { code: string; field: string }[];
  document_id?: string;
}
/** phase196 — the latest ZATCA document of an invoice or credit note. */
export interface ZatcaDocumentState {
  id: string;
  status: 'sending' | 'submitted' | 'rejected' | 'superseded' | 'cancelled' | 'generated';
  reference_number: string | null;   // ZATCA's word: CLEARED / REPORTED / NOT_CLEARED …
  error_message: string | null;
  zatca_kind: 'standard' | 'simplified' | null;
  zatca_icv: number | null;
  zatca_environment: ZatcaEnvironment | null;
  submitted_at: string | null;
  created_at: string;
  /** Phase 2 QR: ZATCA's stamped one once cleared, else the one we signed. */
  qr_data: string | null;
}
export interface ZatcaPendingDocument {
  kind: 'invoice' | 'credit_note';
  id: string;
  number: string;
  date: string;
  document_status: string | null;
  error_message: string | null;
}
export interface ZatcaAPI {
  getDevice(): Promise<ZatcaDevice | null>;
  send(input: { invoice_id?: string; credit_note_id?: string }): Promise<ZatcaSendResult>;
  getDocument(kind: 'invoice' | 'credit_note', id: string): Promise<ZatcaDocumentState | null>;
  pending(limit?: number): Promise<ZatcaPendingDocument[]>;
  setAutoRetry(on: boolean): Promise<void>;
  /** POST /api/zatca/onboard. Errors are thrown as ZatcaOnboardError. */
  onboard(input: { environment: ZatcaEnvironment; otp: string }): Promise<ZatcaOnboardResult>;
}
/** Onboarding refused: code is 'zatca:…' (translated on screen), detail is ZATCA's own text. */
export class ZatcaOnboardError extends Error {
  constructor(public code: string, public detail: string | null, public checks: ZatcaCheckResult[]) {
    super(code);
    this.name = 'ZatcaOnboardError';
  }
}
/** phase175 (E4) — a supplier's e-invoice received through the provider. */
export type EInvoiceInboundStatus = 'received' | 'recorded' | 'ignored';
export interface EInvoiceInboundLine {
  description: string;
  quantity: number;
  unit: string | null;
  unit_price: number;
  line_extension: number;
  tax_category: string | null;
  tax_rate: number;
  seller_item_id: string | null;
}
export interface EInvoiceInboundDocument {
  id: string;
  company_id: string;
  provider: string;
  provider_message_id: string;
  kind: 'invoice' | 'credit_note';
  supplier_endpoint: string | null;
  supplier_tax_id: string | null;
  supplier_name: string | null;
  document_number: string | null;
  issue_date: string | null;
  due_date: string | null;
  currency: string | null;
  tax_amount: number | null;
  total_amount: number | null;
  parsed: { lines?: EInvoiceInboundLine[]; preceding_number?: string | null; allowance_total?: number | null; charge_total?: number | null; tax_exclusive?: number | null };
  supplier_id: string | null;
  status: EInvoiceInboundStatus;
  vendor_bill_id: string | null;
  ignore_reason: string | null;
  handled_at: string | null;
  received_at: string;
}
export interface EInvoiceInboxAPI {
  list(status?: EInvoiceInboundStatus): Promise<EInvoiceInboundDocument[]>;
  getById(id: string): Promise<EInvoiceInboundDocument | null>;
  /** The supplier's XML exactly as received. */
  getPayload(id: string): Promise<string>;
  /** Mark handled; links the bill made from it when given. */
  record(id: string, vendor_bill_id?: string | null): Promise<void>;
  ignore(id: string, reason: string): Promise<void>;
  restore(id: string): Promise<void>;
}
/** phase176 (E5) — Settings → E-invoicing overview for a period. */
export type EInvoiceComplianceState = 'none' | 'generated' | 'sending' | 'submitted' | 'rejected';
export interface EInvoiceComplianceCounts {
  total: number; none: number; generated: number; sending: number; submitted: number; rejected: number;
}
export interface EInvoiceComplianceProblem {
  kind: 'invoice' | 'credit_note';
  id: string; number: string; date: string; total_amount: number; customer: string;
  state: EInvoiceComplianceState; error_message: string | null;
}
export interface EInvoiceComplianceCustomer {
  id: string; name: string; tax_id: string | null;
  missing_peppol: boolean; missing_emirate: boolean; missing_address: boolean;
  /** phase200 (Oman O5) — Oman companies: the customer's Oman VAT number is missing or malformed. */
  missing_vat?: boolean;
}
export interface EInvoiceCompliance {
  from: string; to: string;
  invoices: EInvoiceComplianceCounts;
  credit_notes: EInvoiceComplianceCounts;
  problems: EInvoiceComplianceProblem[];
  customers: EInvoiceComplianceCustomer[];
  inbox_waiting: number;
}
export interface EInvoiceComplianceAPI {
  get(from: string, to: string): Promise<EInvoiceCompliance>;
}
/** phase173 — an e-credit note snapshot. */
export interface RecordCreditNoteEInvoiceInput {
  credit_note_id: string;
  format: EInvoiceFormat;
  jurisdiction: EInvoiceJurisdiction;
  payload: string;
}
export interface MarkEInvoiceSubmittedInput {
  document_id: string;
  irn?: string | null;
  ack_no?: string | null;
  ack_date?: string | null;
  qr_data?: string | null;
  reference?: string | null;
}
export interface EInvoiceActionResult {
  document_id: string;
  status: EInvoiceStatus;
  unchanged?: boolean;
}
export interface EInvoicesAPI {
  /** The current (non-superseded, non-cancelled) e-invoice document, or null. */
  getForInvoice(invoice_id: string): Promise<EInvoiceDocumentRow | null>;
  /** Full history (newest first), incl. superseded/cancelled. */
  listForInvoice(invoice_id: string): Promise<EInvoiceDocumentRow[]>;
  /** Snapshot a client-generated payload for a confirmed invoice (hashes payload). */
  record(input: RecordEInvoiceInput): Promise<EInvoiceActionResult>;
  /** Record the manual government reference and mark the document submitted. */
  markSubmitted(input: MarkEInvoiceSubmittedInput): Promise<EInvoiceActionResult>;
  /** Cancel an active (generated or submitted) document. A sent UAE document is refused (phase173). */
  cancel(document_id: string, reason?: string): Promise<EInvoiceActionResult>;
  /** phase174 — send a generated document to the company's provider (POST /api/einvoice/send). */
  send(document_id: string): Promise<EInvoiceSendResult>;
  // phase173 — e-credit notes
  getForCreditNote(credit_note_id: string): Promise<EInvoiceDocumentRow | null>;
  listForCreditNote(credit_note_id: string): Promise<EInvoiceDocumentRow[]>;
  recordCreditNote(input: RecordCreditNoteEInvoiceInput): Promise<EInvoiceActionResult>;
}

// ── AC-5A — fixed assets + depreciation ──────────────────────────────────────
export type DepreciationMethodDb = 'straight_line' | 'reducing_balance';
export type FixedAssetStatus = 'active' | 'disposed' | 'fully_depreciated' | 'void';
export interface FixedAssetRow {
  id: string;
  company_id: string;
  asset_tag: string | null;
  name: string;
  category: string | null;
  acquisition_date: string;
  in_service_date: string;
  cost: number;
  salvage_value: number;
  useful_life_months: number;
  method: DepreciationMethodDb;
  wdv_rate: number;
  asset_account_code: string;
  accum_dep_account_code: string;
  expense_account_code: string;
  accumulated_depreciation: number;
  last_depreciated_period: string | null;
  status: FixedAssetStatus;
  disposal_date: string | null;
  disposal_proceeds: number | null;
  disposal_gain_loss: number | null;
  disposal_je_id: string | null;
  notes: string | null;
  created_at: string;   created_by: string | null;
  updated_at: string;
  /** phase126 — the purchase (bill or expense) that bought it, if any. */
  purchase_id?: string | null;
  /** phase127 — units this row holds (1 before phase127). */
  quantity?: number;
  /** phase127 — set on the row split off by a partial disposal. */
  parent_asset_id?: string | null;
  void_reason?: string | null;
  voided_at?: string | null;
}

// ── phase126 — fixed asset purchase (credit = vendor bill, cash/bank = expense)
export type AssetPurchasePaymentType = 'credit' | 'cash' | 'bank';
/** Per-line register details kept on the purchase until it posts. */
export interface AssetPurchaseSpec {
  sort_order: number;
  name: string;
  asset_tag?: string | null;
  category?: string | null;
  in_service_date?: string | null;
  salvage_value?: number;
  useful_life_months?: number;
  method?: DepreciationMethodDb;
  wdv_rate?: number;
  accum_dep_account_code?: string;
  expense_account_code?: string;
}
export interface FixedAssetPurchaseRow {
  id: string;
  company_id: string;
  payment_type: AssetPurchasePaymentType;
  doc_type: 'vendor_bill' | 'expense';
  doc_id: string;
  status: 'draft' | 'posted';
  asset_specs: AssetPurchaseSpec[];
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}
export type FixedAssetPurchaseInsert = Pick<FixedAssetPurchaseRow,
  'company_id' | 'payment_type' | 'doc_type' | 'doc_id' | 'asset_specs' | 'notes'>;
export type FixedAssetPurchaseUpdate = Partial<Pick<FixedAssetPurchaseRow,
  'payment_type' | 'doc_type' | 'doc_id' | 'asset_specs' | 'notes'>>;
export interface PostAssetPurchaseResult {
  purchase_id: string;
  doc_type: 'vendor_bill' | 'expense';
  doc_id: string;
  doc_number: string;
  assets_created: number;
}
export interface FixedAssetInsert {
  asset_tag?: string | null;
  name: string;
  category?: string | null;
  acquisition_date: string;
  in_service_date: string;
  cost: number;
  salvage_value: number;
  useful_life_months: number;
  method: DepreciationMethodDb;
  wdv_rate: number;
  asset_account_code: string;
  accum_dep_account_code?: string;
  expense_account_code?: string;
  notes?: string | null;
  /** phase127 */
  quantity?: number;
}
export type FixedAssetUpdate = Partial<FixedAssetInsert>;
export interface DepreciationEntryRow {
  id: string;
  company_id: string;
  asset_id: string;
  period_end: string;
  charge: number;
  book_value_after: number;
  journal_entry_id: string | null;
  reversed_at: string | null;
  reversed_je_id: string | null;
  created_at: string;
}
export interface RunDepreciationResult { entries_posted: number; total_charge: number; period_end: string }
export interface DisposeAssetInput { asset_id: string; disposal_date: string; proceeds: number; proceeds_account_code: string }
export interface DisposeAssetResult { journal_entry_id: string; gain_loss: number; status: string }
/** phase127 — dispose part of an asset's units (the whole quantity = a normal disposal). */
export interface DisposeAssetPartialInput extends DisposeAssetInput { quantity: number }
export interface ReverseDepreciationResult { reversed_entry_id: string; journal_entry_id: string; charge: number }
export interface FixedAssetsAPI {
  list(company_id: string): Promise<FixedAssetRow[]>;
  getById(id: string): Promise<FixedAssetRow | null>;
  create(company_id: string, row: FixedAssetInsert): Promise<FixedAssetRow>;
  update(id: string, row: FixedAssetUpdate): Promise<void>;
  remove(id: string): Promise<void>;
  listEntries(asset_id: string): Promise<DepreciationEntryRow[]>;
  /** AC-5C — every posted charge in a window, across all assets (schedule report). */
  listEntriesForPeriod(company_id: string, from: string, to: string): Promise<DepreciationEntryRow[]>;
  /** Post depreciation for every active asset up to the given month-end. */
  runDepreciation(period_end: string): Promise<RunDepreciationResult>;
  dispose(input: DisposeAssetInput): Promise<DisposeAssetResult>;
  /** phase127 — split off `quantity` units and dispose them. */
  disposePartial(input: DisposeAssetPartialInput): Promise<DisposeAssetResult>;
  /** phase127 — void a register entry made in error (nothing posted on it). */
  voidAsset(asset_id: string, reason: string): Promise<void>;
  /** LIFO-reverse the latest depreciation entry (correction path). */
  reverseLast(asset_id: string): Promise<ReverseDepreciationResult>;

  // ── phase126 — purchase an asset (credit via vendor bill, cash/bank via expense)
  listPurchases(company_id: string): Promise<FixedAssetPurchaseRow[]>;
  getPurchase(id: string): Promise<FixedAssetPurchaseRow | null>;
  createPurchase(row: FixedAssetPurchaseInsert): Promise<FixedAssetPurchaseRow>;
  updatePurchase(id: string, patch: FixedAssetPurchaseUpdate): Promise<void>;
  /** Confirm the carrying document and create one register row per line — atomically. */
  postPurchase(id: string): Promise<PostAssetPurchaseResult>;
  /** Reverse through the document's own control and remove its register rows. */
  reopenPurchase(id: string): Promise<void>;
  /** Delete a draft purchase together with its draft document. */
  deletePurchaseDraft(id: string): Promise<void>;
}

// ── AC-6A — prepaid / deferred-revenue / accrual schedules ───────────────────
export type AmortizationKindDb = 'prepaid_expense' | 'deferred_revenue' | 'accrued_expense';
export type AmortizationStatus = 'active' | 'completed' | 'cancelled';
export interface AmortizationScheduleRow {
  id: string;
  company_id: string;
  kind: AmortizationKindDb;
  name: string;
  reference: string | null;
  contact_id: string | null;
  bs_account_code: string;
  pl_account_code: string;
  total_amount: number;
  periods: number;
  start_date: string;
  amortized_amount: number;
  periods_posted: number;
  last_period_end: string | null;
  status: AmortizationStatus;
  cancelled_at: string | null;  cancelled_by: string | null;  cancel_reason: string | null;
  notes: string | null;
  created_at: string;  created_by: string | null;
  updated_at: string;
}
export interface AmortizationScheduleInsert {
  kind: AmortizationKindDb;
  name: string;
  reference?: string | null;
  contact_id?: string | null;
  bs_account_code: string;
  pl_account_code: string;
  total_amount: number;
  periods: number;
  start_date: string;
  notes?: string | null;
}
export type AmortizationScheduleUpdate = Partial<AmortizationScheduleInsert>;
export interface AmortizationEntryRow {
  id: string;
  company_id: string;
  schedule_id: string;
  period_index: number;
  period_end: string;
  amount: number;
  remaining_after: number;
  journal_entry_id: string | null;
  reversed_at: string | null;
  reversed_je_id: string | null;
  created_at: string;
}
export interface RunAmortizationResult { entries_posted: number; total_amount: number; period_end: string }
export interface ReverseAmortizationResult { reversed_entry_id: string; journal_entry_id: string; amount: number }
export interface CancelAmortizationResult { schedule_id: string; status: string; amortized_amount: number; remaining: number }
export interface AmortizationAPI {
  list(company_id: string): Promise<AmortizationScheduleRow[]>;
  getById(id: string): Promise<AmortizationScheduleRow | null>;
  create(company_id: string, row: AmortizationScheduleInsert): Promise<AmortizationScheduleRow>;
  update(id: string, row: AmortizationScheduleUpdate): Promise<void>;
  remove(id: string): Promise<void>;
  listEntries(schedule_id: string): Promise<AmortizationEntryRow[]>;
  /** Post every installment due up to the given month-end, across all schedules. */
  run(period_end: string): Promise<RunAmortizationResult>;
  /** LIFO-reverse the latest posted installment (correction path). */
  reverseLast(schedule_id: string): Promise<ReverseAmortizationResult>;
  /** Stop future postings; recognised amounts stay recognised. */
  cancel(schedule_id: string, reason?: string): Promise<CancelAmortizationResult>;
}

// ── AC-7A — India TDS (withholding) ──────────────────────────────────────────
export type TdsRateReasonDb = 'section' | 'no_pan_206aa' | 'certificate';
export type TdsDeductionStatus = 'posted' | 'reversed';
export interface TdsSectionRow {
  id: string;
  company_id: string;
  code: string;
  description: string;
  rate_individual: number;
  rate_other: number;
  single_threshold: number;
  annual_threshold: number;
  effective_from: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}
export interface TdsSectionInsert {
  code: string;
  description: string;
  rate_individual: number;
  rate_other: number;
  single_threshold: number;
  annual_threshold: number;
  effective_from?: string;
  is_active?: boolean;
}
export type TdsSectionUpdate = Partial<TdsSectionInsert>;
export interface TdsDeductionRow {
  id: string;
  company_id: string;
  vendor_bill_id: string;
  contact_id: string;
  section_code: string;
  base_amount: number;
  rate: number;
  rate_reason: TdsRateReasonDb;
  amount: number;
  deduction_date: string;
  ap_account_code: string;
  tds_account_code: string;
  journal_entry_id: string | null;
  status: TdsDeductionStatus;
  reversed_at: string | null;
  reversed_by: string | null;
  reversed_je_id: string | null;
  notes: string | null;
  created_at: string;
  created_by: string | null;
}
export interface RecordTdsInput {
  vendor_bill_id: string;
  section_code: string;
  base_amount: number;
  rate: number;
  deduction_date: string;
  rate_reason?: TdsRateReasonDb;
}
export interface RecordTdsResult { deduction_id: string; amount: number; journal_entry_id: string; status: string }
export interface ReverseTdsResult { deduction_id: string; status: string; journal_entry_id: string; amount: number }
export interface TdsAPI {
  listSections(company_id: string): Promise<TdsSectionRow[]>;
  createSection(company_id: string, row: TdsSectionInsert): Promise<TdsSectionRow>;
  updateSection(id: string, row: TdsSectionUpdate): Promise<void>;
  removeSection(id: string): Promise<void>;
  listDeductions(company_id: string, from?: string, to?: string): Promise<TdsDeductionRow[]>;
  listDeductionsForBill(vendor_bill_id: string): Promise<TdsDeductionRow[]>;
  /** phase114 — posted (unreversed) TDS per bill id; settles the bill like a payment. */
  getWithheldMap(company_id: string): Promise<Record<string, number>>;
  /** Base already deducted against this vendor in the given window (threshold check). */
  ytdBaseForContact(company_id: string, contact_id: string, from: string, to: string): Promise<number>;
  /** Post Dr AP / Cr TDS Payable against a confirmed vendor bill. */
  record(input: RecordTdsInput): Promise<RecordTdsResult>;
  reverse(deduction_id: string): Promise<ReverseTdsResult>;
}

export interface SalesQuotesAPI {
  list(company_id: string): Promise<SalesQuoteRow[]>;
  getById(id: string): Promise<SalesQuoteRow | null>;
  getItems(quote_id: string): Promise<SalesQuoteItemRow[]>;
  create(row: SalesQuoteInsert, items: SalesQuoteItemInsert[]): Promise<SalesQuoteRow>;
  update(id: string, row: SalesQuoteUpdate, items: SalesQuoteItemInsert[]): Promise<void>;
  convertToInvoice(quote_id: string): Promise<InvoiceRow>;
  remove(id: string): Promise<void>;
  getNextNumber(company_id: string): Promise<string>;
}

/** What the order screen sends; numbers, statuses and dates of change are the server's. */
export type SalesOrderHeader = Pick<SalesOrderRow, 'contact_id' | 'date' | 'currency'> & Partial<SalesOrderRow>;
export type SalesOrderItemInput = Omit<Tables['sales_order_items']['Insert'], 'id' | 'order_id' | 'created_at'> & PackLineFields;
export type DeliveryNoteHeader = Pick<DeliveryNoteRow, 'sales_order_id' | 'date'> & Partial<DeliveryNoteRow>;
export type DeliveryNoteItemInput = Omit<Tables['delivery_note_items']['Insert'], 'id' | 'delivery_note_id' | 'created_at'> & PackLineFields;

/** One product of an order, in base units, worked out from the documents. */
export interface SalesOrderProgress {
  product_id: string;
  is_service: boolean;
  ordered: number;
  delivered: number;
  invoiced: number;
  /** On invoices still in draft: not invoiced yet, but already being handled. */
  on_draft_invoice: number;
}
export interface SalesOrderState { delivered: 'none' | 'part' | 'full' | 'na'; invoiced: 'none' | 'part' | 'full' }
/** Goods on confirmed orders that are not invoiced yet, by product. */
export type ReservedStock = Record<string, { total: number; by_warehouse: Record<string, number> }>;

/** phase219 — orders hold goods back; they post nothing (Doc 3 A1 posts at the invoice). */
export interface SalesOrdersAPI {
  list(company_id: string): Promise<SalesOrderRow[]>;
  getById(id: string): Promise<SalesOrderRow | null>;
  getItems(order_id: string): Promise<SalesOrderItemRow[]>;
  /** Header and lines together. Returns the id. */
  save(id: string | null, header: SalesOrderHeader, items: SalesOrderItemInput[]): Promise<string>;
  setStatus(id: string, status: 'confirmed' | 'closed' | 'void', reason?: string): Promise<void>;
  /** Drafts only. */
  remove(id: string): Promise<void>;
  progress(order_id: string): Promise<SalesOrderProgress[]>;
  /** Delivered / invoiced state of every confirmed or closed order. */
  states(): Promise<Record<string, SalesOrderState>>;
  reserved(): Promise<ReservedStock>;
}

export interface DeliveryNotesAPI {
  list(company_id: string): Promise<DeliveryNoteRow[]>;
  getById(id: string): Promise<DeliveryNoteRow | null>;
  getItems(delivery_note_id: string): Promise<DeliveryNoteItemRow[]>;
  save(id: string | null, header: DeliveryNoteHeader, items: DeliveryNoteItemInput[]): Promise<string>;
  setStatus(id: string, status: 'delivered' | 'void', reason?: string): Promise<void>;
  remove(id: string): Promise<void>;
}

export interface PaymentsAPI {
  list(company_id: string, type?: 'inbound' | 'outbound'): Promise<PaymentRow[]>;
  getById(id: string): Promise<PaymentRow | null>;
  getAllocations(payment_id: string): Promise<PaymentAllocationRow[]>;
  create(row: PaymentInsert, allocations?: PaymentAllocationInsert[]): Promise<PaymentRow>;
  /**
   * Update a DRAFT payment + replace its allocations atomically.
   * Server-side guards: refuses if status != 'draft', refuses if any
   * allocation doesn't belong to this contact, refuses if total > amount.
   */
  update(id: string, row: Partial<PaymentInsert>, allocations?: PaymentAllocationInsert[]): Promise<PaymentRow>;
  confirm(payment_id: string): Promise<PaymentConfirmResult>;
  /** Confirm a DRAFT receipt as a Post-Dated Cheque: posts to 1250 PDC
   *  Receivable (not bank) and creates a linked pdc_cheques record that flows
   *  through Banking → PDC Received (clear-to-bank / bounce / cancel). */
  confirmAsPdc(payment_id: string, cheque: PdcChequeInput): Promise<ConfirmPdcResult>;
  applyAdvance(payment_id: string, invoice_id: string, amount: number): Promise<ApplyAdvanceResult>;
  void(payment_id: string, reason?: string): Promise<void>;
  /** Reopen a CONFIRMED receipt for editing: reverses its GL posting +
   *  advance applications, drops allocations, flips status back to 'draft'.
   *  Refuses if not confirmed, bank-reconciled, or in a locked period. */
  reopen(payment_id: string): Promise<void>;
  /** Hard-delete a DRAFT payment (and its allocations). Refuses if not draft —
   *  confirmed payments must be voided, never deleted. */
  deleteDraft(payment_id: string): Promise<void>;
  getNextNumber(company_id: string): Promise<string>;
  /**
   * Sum of allocations (amount_applied + discount) per doc id for the whole
   * company, filtered by doc_type. Used by list pages to show payment
   * status (Paid / Partial / Unpaid) without N round-trips.
   */
  getAppliedMap(company_id: string, doc_type: 'invoice' | 'vendor_bill'): Promise<Record<string, number>>;

  /**
   * S2/S3 — refund part or all of a contact's advance balance.
   *
   * A refund is an ordinary payment row the schema already allowed, in the
   * direction opposite to the original advance:
   *   customer refund   outbound + advance  ->  Dr 2400 / Cr bank
   *   vendor   refund   inbound  + advance  ->  Dr bank / Cr 1400
   *
   * Each creates the draft and confirms it in one call, deleting the draft if
   * the confirm is rejected, so a half-made refund cannot linger. The amount is
   * capped SERVER-SIDE at the contact's ledger balance — never trust the UI for
   * that.
   */
  /** Z5 — every refund raised against one document, newest first. Void
   *  ones are included: the page shows them struck through rather than
   *  claiming the money went back when it came straight out again. */
  listForDocument(doc_type: RefundSourceDocType, doc_id: string): Promise<DocumentRefund[]>;
  /** Z5b — every document of one kind that has a LIVE refund against it,
   *  for a list page. One query instead of one per row. Void refunds are
   *  excluded here: a cancelled refund must not mark a note Refunded. */
  listRefundedDocIds(company_id: string, doc_type: RefundSourceDocType): Promise<string[]>;
  refundCustomerAdvance(input: RefundAdvanceInput): Promise<RefundResult>;
  refundVendorAdvance(input: RefundAdvanceInput): Promise<RefundResult>;
  /**
   * R5a — refund a credit balance sitting on 1200 AR, which is where a
   * credit note leaves the money when the customer had already paid.
   * Distinct from refundCustomerAdvance, which empties 2400 Customer
   * Advances: that is money taken BEFORE a sale, this is money owed AFTER
   * one. The ceiling is the contact's NET position on 1200, so a customer
   * who owes more than they are owed cannot be refunded at all.
   */
  refundCustomerCredit(input: RefundAdvanceInput): Promise<RefundResult>;
  /**
   * P4 — take back money a SUPPLIER owes us, which is where a debit note
   * leaves it when the bill had already been paid. Mirror of
   * refundCustomerCredit in the other direction: Dr bank / Cr 2100. Distinct
   * from refundVendorAdvance, which empties 1400 Vendor Advances — that is
   * money we paid BEFORE a bill, this is money owed back AFTER one. The
   * ceiling is the supplier's NET position on 2100, so a supplier we still
   * owe more to cannot refund us at all.
   */
  refundVendorCredit(input: RefundAdvanceInput): Promise<RefundResult>;
  /** phase145 — remove a refund draft that was never sent for approval (drafts only). */
  discardRefundDraft(payment_id: string): Promise<void>;
  /** Reverses the refund at its VOUCHER date and marks the payment void. */
  voidCustomerRefund(payment_id: string, reason?: string): Promise<void>;
  voidVendorRefund(payment_id: string, reason?: string): Promise<void>;
  /** R5a — mirror of voidCustomerRefund for the 1200 credit refund. */
  voidCustomerCreditRefund(payment_id: string, reason?: string): Promise<void>;
  /** P4 — mirror of the above for the 2100 vendor credit refund. */
  voidVendorCreditRefund(payment_id: string, reason?: string): Promise<void>;
}

export interface RefundAdvanceInput {
  /** phase145 — create the draft only (it goes for approval); nothing is posted. */
  draft_only?:     boolean;
  company_id:      string;
  contact_id:      string;
  date:            string;
  amount:          number;
  currency:        string;
  bank_account_id: string;
  reference?:      string | null;
  notes?:          string | null;
  /** Z5 (phase90) — the document this refund was raised from, so the
   *  document can later say it was refunded and by which payment.
   *  Provenance only: deliberately NOT a payment_allocations row, because
   *  those are how AR settlement is derived and a synthetic one would
   *  corrupt balances. Omitted from a refund raised on a contact page,
   *  where there is no single source document to name. */
  source_doc_type?: RefundSourceDocType | null;
  source_doc_id?:   string | null;
}

export type RefundSourceDocType =
  | 'credit_note' | 'sales_return' | 'debit_note' | 'purchase_return';

/** A document type whose money movements can be shown on it. */
export type PaymentTraceDocType = 'invoice' | 'vendor_bill' | 'expense' | 'credit_note' | 'debit_note';

/**
 * One verified money movement behind a document, read from the records that
 * actually settle it — never inferred from a status:
 *  - 'payment': a receipt / vendor payment allocated to the document
 *    (payment_allocations → payments);
 *  - 'refund':  a refund raised against the document (payments.source_doc_*);
 *  - 'ledger':  a posted GL line on a bank / cash account tagged with the
 *    document (used for expenses, which are paid when they are posted).
 * Fields a document never recorded are null — the UI says "Not recorded".
 */
export interface DocumentPaymentLine {
  kind:           'payment' | 'refund' | 'ledger';
  id:             string;
  number:         string | null;
  date:           string;
  /** payments.status, or for ledger lines: 'posted' | 'reversed' | 'reversal'. */
  status:         string;
  /** Applied to this document (payment), refunded (refund), or bank/cash movement (ledger: credit − debit). */
  amount:         number;
  discount:       number;
  currency:       string | null;
  account_name:   string | null;
  account_type:   string | null;
  account_number: string | null;
  method:         string | null;
  reference:      string | null;
  counterparty:   string | null;
}

export interface DocumentPaymentsAPI {
  /** RLS-scoped: only the caller's own company rows are ever returned. */
  list(doc_type: PaymentTraceDocType, doc_id: string): Promise<DocumentPaymentLine[]>;
}

/** Z5 — a refund already raised against a document. */
export interface DocumentRefund {
  id:             string;
  payment_number: string;
  date:           string;
  amount:         number;
  currency:       string;
  status:         string;
}

export interface RefundResult {
  payment_id:       string;
  payment_number:   string;
  journal_entry_id: string;
  entry_number:     string;
  amount:           number;
  /** The contact's remaining advance balance after the refund. */
  advance_after:    number;
}

/**
 * What last moved through a bank/cash account. Derived at read time from
 * gl_active (Rule 1 - never a cached column on bank_accounts), so it cannot
 * drift from the ledger.
 */
export interface BankAccountActivity {
  /** Date of the most recent posted, non-reversed GL line. */
  last_date: string | null;
  /** The document that caused it, for drill-through. Either may be null. */
  related_doc_type: string | null;
  related_doc_id: string | null;
  /** The GL line's own description, used when there is no linked document. */
  description: string | null;
  /** Debit side of that line (money in) — picks the other account of a transfer. */
  debit?: number;
  /** Who / reference / note of the linked document (doc-details). */
  details?: string | null;
}

/**
 * Narrow identifier projections used for duplicate detection. Deliberately
 * only the fields that identify a record - fetching whole rows to compare a
 * phone number would be wasteful, and the warning needs nothing else.
 */
export interface ContactIdentityRow {
  id: string; name: string;
  phone: string | null; mobile: string | null;
  email: string | null; tax_id: string | null;
}
export interface ProductIdentityRow {
  id: string; name: string;
  sku: string | null; oe_number: string | null; barcode: string | null;
}

/** One table's worth of a company backup. */
export interface BackupTable {
  table: string;
  rows: Record<string, unknown>[];
  /** True when the hard row cap was reached and rows are MISSING. Surfaced
   *  loudly: a backup that is quietly short is worse than no backup. */
  truncated: boolean;
  /** Set when the table could not be read at all (e.g. the role may not).
   *  Recorded rather than thrown, so one unreadable table cannot deny the
   *  user the other 88. */
  error?: string;
}

export interface BackupResult {
  company_id: string;
  company_name: string;
  generated_at: string;
  tables: BackupTable[];
  total_rows: number;
  truncated_tables: string[];
  failed_tables: string[];
}

export interface BackupAPI {
  /**
   * Read every table this company owns, as the signed-in user, through RLS.
   *
   * Never uses the service key: the rows a user can export are exactly the
   * rows they could already read in the app. The export adds reach, not
   * access.
   *
   * @param onProgress called before each table so the UI can show which one
   *        is in flight — a 89-table read is long enough that a frozen
   *        button looks broken.
   */
  exportAll(
    company_id: string,
    onProgress?: (table: string, index: number, total: number) => void,
  ): Promise<BackupResult>;
}

export interface BankAccountsAPI {
  /** Active bank accounts. Default `includeInactive=false` keeps pickers clean. */
  list(company_id: string, opts?: { includeInactive?: boolean }): Promise<BankAccountRow[]>;
  /**
   * Latest ledger activity per account, keyed by bank_account id.
   *
   * One indexed `limit 1` query per account rather than one wide scan: the
   * accounts are few (a handful per company) and `(account_id, date)` is
   * indexed, so this stays cheap and, unlike a capped bulk fetch, cannot
   * lose a quiet account behind a busy one.
   *
   * Accounts with no `coa_account_id`, and accounts that have never been
   * posted to, are simply absent from the result.
   */
  listActivity(
    company_id: string,
    accounts: Array<{ id: string; coa_account_id: string | null }>,
  ): Promise<Record<string, BankAccountActivity>>;
  getById(id: string): Promise<BankAccountRow | null>;
  create(row: BankAccountInsert): Promise<BankAccountRow>;
  update(id: string, row: Partial<BankAccountInsert>): Promise<void>;
  /** Hard delete. Will fail if any payment / expense / bank_transfer / pdc / reconciliation references it. */
  remove(id: string): Promise<void>;
}

export interface TaxRatesAPI {
  /** Returns only is_active=true rates (used by invoice/bill dropdowns). */
  list(company_id: string): Promise<TaxRateRow[]>;
  /** Returns ALL rates including inactive (used by settings page). */
  listAll(company_id: string): Promise<TaxRateRow[]>;
  create(row: TaxRateInsert): Promise<TaxRateRow>;
  update(id: string, patch: Partial<TaxRateInsert>): Promise<void>;
  /** Insert Standard 5%, Zero-rated 0%, Exempt for the company (idempotent per tax_type). */
  seedDefaults(company_id: string): Promise<void>;
}

// Phase 13.03 — dashboard summary cards (Income/Expense, Top Expenses,
// Bank Balances, Watchlist). One round trip via the get_dashboard_cards RPC.
export interface DashboardCards {
  period_start_12mo: string;
  period_start_fy:   string;
  /** Phase 100 — the window the FLOW cards actually covered, so they can
   *  label themselves instead of claiming "Last 12 months" regardless. */
  period_from?:      string;
  period_to?:        string;
  /** False when no window was requested and the card kept its own default. */
  period_explicit?:  boolean;
  /** Phase 100 — the company's CURRENT fiscal year start, derived from
   *  companies.fiscal_year_start rather than assumed to be 1 January. */
  fiscal_year_start?: string;
  monthly_pl:        Array<{ month: string; income: number; expense: number }>;
  top_expenses:      Array<{ account_code: string; account_name: string; amount: number }>;
  top_expenses_others: number;
  top_expenses_total:  number;
  bank_balances:     Array<{
    id: string; name: string; currency: string;
    account_type: string; balance: number;
  }>;
  watchlist:         Array<{ id: string; name: string; balance: number }>;
}

export interface ReportsAPI {
  getProfitAndLoss(company_id: string, from: string, to: string): Promise<ProfitAndLoss>;
  getBalanceSheet(company_id: string, as_of_date: string): Promise<BalanceSheet>;
  getARAgingReport(company_id: string, as_of_date: string): Promise<ARAgingReport>;

  /**
   * Per-contact breakdown of any control GL account (1200 AR, 2100 AP,
   * 2400 Customer Advances, 1400 Vendor Advances, etc.) as of a specific
   * date. Used to drill into Trial Balance / Balance Sheet rows.
   * Cumulative from fiscal start to `as_of_date`; returns one line per
   * distinct contact_id with debits, credits, and net balance.
   */
  getControlAccountByContact(
    company_id: string,
    account_code: string,
    as_of_date: string,
  ): Promise<ControlAccountContactLine[]>;
  getCustomerStatement(company_id: string, contact_id: string, from: string, to: string): Promise<CustomerStatement>;
  getStockValuation(company_id: string, as_of_date: string): Promise<StockValuationReport>;
  getAPAgingReport(company_id: string, as_of_date: string): Promise<APAgingReport>;
  /** phase201 — India MSME 45-day payments (bills from micro/small suppliers dated from–to, as of as_of). */
  getMsmePayments(from: string, to: string, as_of: string): Promise<MsmePaymentsReport>;
  getSupplierStatement(company_id: string, contact_id: string, from: string, to: string): Promise<SupplierStatement>;
  getGRNReconciliation(company_id: string, as_of_date: string): Promise<GRNReconciliationReport>;
  // Phase 6 reports
  getStockMovement(company_id: string, params: { product_id?: string; warehouse_id?: string; date_from: string; date_to: string; hide_reversed?: boolean }): Promise<StockMovementLine[]>;
  getSlowMoving(company_id: string, params: { threshold_days: number }): Promise<SlowMovingLine[]>;
  getReorderReport(company_id: string): Promise<ReorderLine[]>;
  getStockAging(company_id: string): Promise<StockAgingLine[]>;
  getInventoryAdjustmentReport(company_id: string, params: { date_from: string; date_to: string }): Promise<InventoryAdjustmentReportLine[]>;
  // Phase 8 reports
  dailyCash(company_id: string, date: string): Promise<DailyCashLine[]>;
  /**
   * phase108 — revenue, cost and margin per project. Pass null for from/to to
   * get a job's whole life, which is the usual job-costing question.
   */
  projectProfitability(
    company_id: string,
    from: string | null,
    to: string | null,
  ): Promise<ProjectProfitabilityRow[]>;
  bankRecon(company_id: string, account_id: string, date_from: string, date_to: string): Promise<BankReconLine[]>;
  // Phase 10 reports
  getSalesByCustomer(company_id: string, from: string, to: string): Promise<SalesByCustomerLine[]>;
  getSalesByProduct(company_id: string, from: string, to: string): Promise<SalesByProductLine[]>;
  /** R6a — confirmed sales returns in the period, grouped by reason code. */
  getSalesReturnsByReason(company_id: string, from: string, to: string): Promise<SalesReturnReasonLine[]>;
  /** R6a — confirmed purchase returns in the period, grouped by reason code. */
  getPurchaseReturnsByReason(company_id: string, from: string, to: string): Promise<PurchaseReturnReasonLine[]>;
  getSalesByBrand(company_id: string, from: string, to: string): Promise<SalesByBrandLine[]>;
  getSalesByVehicle(company_id: string, from: string, to: string): Promise<SalesByVehicleLine[]>;
  getSalesBySalesperson(company_id: string, from: string, to: string): Promise<SalesBySalespersonLine[]>;
  getSalesTrend(company_id: string, from: string, to: string, bucket: 'day' | 'week' | 'month'): Promise<SalesTrendLine[]>;
  getPurchasesBySupplier(company_id: string, from: string, to: string): Promise<PurchasesBySupplierLine[]>;
  getPurchasesByProduct(company_id: string, from: string, to: string): Promise<PurchasesByProductLine[]>;
  getOutstandingPOs(company_id: string): Promise<OutstandingPOLine[]>;
  getVATReturn(company_id: string, from: string, to: string): Promise<VATReturn>;
  /**
   * AC-3 — jurisdiction-aware tax return (UAE VAT / India GST) for a period.
   * Read-only: aggregates the posted GL tax accounts (posted-only by
   * construction) + reconciles against document-derived tax. Recomputes no tax.
   */
  getTaxReturn(company_id: string, from: string, to: string): Promise<TaxReturn>;
  getAuditLog(company_id: string, params: { from?: string; to?: string; limit?: number }): Promise<AuditLogLine[]>;
  /**
   * Audit log entries for a specific document (entity_type, entity_id).
   * Used by the per-document Activity tab on editors. Sorted newest first.
   */
  getEntityAuditLog(company_id: string, entity_type: string, entity_id: string, limit?: number): Promise<AuditLogLine[]>;
  /**
   * phase138 — everything the Activity panel shows for one document: when (and,
   * for documents made after phase138, by whom) it was created, its audit
   * history, and the documents that followed from it (payments applied, the
   * invoice made from a quote, …). Read-only; nothing is stored.
   */
  getDocumentActivity(company_id: string, kind: ActivityDocKind, id: string): Promise<DocumentActivity>;
  getReversalTrail(company_id: string, from: string, to: string): Promise<ReversalTrailLine[]>;
  getCashFlow(company_id: string, from: string, to: string): Promise<CashFlowStatement>;
  /**
   * @param range Optional explicit window from the period dropdown. `from: ''`
   *              means unbounded (All time). Omitted = today only, which is
   *              what the dashboard asked for before Phase 97.
   */
  getOwnerDashboard(
    company_id: string,
    range?: { from: string; to: string },
  ): Promise<OwnerDashboard>;
  /** Phase 13.03 — bottom-of-dashboard cards (Income/Expense 12mo,
   *  Top Expenses YTD, Bank Balances, Watchlist) in one round trip. */
  /**
   * @param range Optional window for the FLOW cards (Income vs Expense, Top
   *              Expenses). Bank balances ignore it: a balance is a position,
   *              not a flow. Omitted = each card's own default.
   */
  getDashboardCards(
    company_id: string,
    range?: { from: string; to: string },
  ): Promise<DashboardCards>;
}

// ── Phase 10 report types ─────────────────────────────────────────────────────

export interface SalesByCustomerLine {
  contact_id: string;
  contact_name: string;
  invoice_count: number;
  gross_sales: number;
  returns: number;
  net_sales: number;
  gross_profit: number;
  gp_pct: number;
}

/**
 * R6a — one row of the Returns Analysis report, sales side.
 *
 * `written_off` is the cost of lines marked damaged. It is the same figure
 * phase 76 debits to 6700 Inventory Loss, computed the same way
 * (qty x unit_cost), so the report and the ledger agree by construction
 * rather than by coincidence.
 */
export interface SalesReturnReasonLine {
  reason:          string;    // '' when the document carries no reason code
  returns:         number;    // how many return documents
  qty:             number;
  credit_value:    number;    // gross credit issued, from the linked credit notes
  restocked_value: number;    // cost of lines that went back on the shelf
  written_off:     number;    // cost of damaged lines — posts to 6700
  fees:            number;    // restocking fees retained (R4b)
}

/**
 * R6a — purchase side. Deliberately has no `written_off`: condition exists on
 * purchase_return_items but nothing posts from it, so a write-off column here
 * would imply a GL entry that is never made.
 */
export interface PurchaseReturnReasonLine {
  reason:      string;
  returns:     number;
  qty:         number;
  debit_value: number;   // value debited back to the supplier
  cost:        number;   // cost of the goods that went back
}

export interface SalesByProductLine {
  product_id: string;
  sku: string;
  product_name: string;
  brand_name: string;
  qty_sold: number;
  net_sales: number;
  gross_profit: number;
  gp_pct: number;
}

export interface SalesByBrandLine {
  brand_id: string;
  brand_name: string;
  qty_sold: number;
  revenue: number;
  gross_profit: number;
  gp_pct: number;
  stock_value: number;
}

export interface SalesByVehicleLine {
  make_id: string;
  make_name: string;
  model_id: string | null;
  model_name: string | null;
  qty: number;
  revenue: number;
  gross_profit: number;
}

export interface SalesBySalespersonLine {
  salesperson_id: string | null;
  salesperson_name: string;
  invoice_count: number;
  /** Confirmed invoices minus confirmed credit notes, excl. VAT. */
  net_sales: number;
  /** Confirmed credit notes attributed to this salesperson, excl. VAT. */
  returns_total: number;
  gross_profit: number;
  gp_pct: number;
  avg_invoice_value: number;
  /** From the salespeople master; null for the Unassigned bucket. */
  commission_pct: number | null;
  /** net_sales × commission_pct / 100, floored at 0. */
  commission: number;
}

export interface SalesTrendLine {
  bucket: string;
  invoice_count: number;
  gross_sales: number;
  returns: number;
  net_sales: number;
  gross_profit: number;
}

export interface PurchasesBySupplierLine {
  contact_id: string;
  contact_name: string;
  bill_count: number;
  gross_purchases: number;
  returns: number;
  net_purchases: number;
  pct_of_total: number;
}

export interface PurchasesByProductLine {
  product_id: string;
  sku: string;
  product_name: string;
  qty_purchased: number;
  total_cost: number;
  avg_unit_cost: number;
}

export interface OutstandingPOLine {
  po_id: string;
  po_number: string;
  supplier_name: string;
  date: string;
  expected_delivery: string | null;
  total: number;
  received_value: number;
  pending_value: number;
}

export interface VATReturnBox {
  box: string;
  label: string;
  taxable_amount: number;
  vat_amount: number;
}

/** Place-wise breakdown row — emirates get their official VAT201 box code (1a–1g). */
export interface VATReturnRegionRow {
  region_name: string;
  box: string | null;
  taxable_amount: number;
  vat_amount: number;
}

export interface VATReturn {
  period_start: string;
  period_end: string;
  output_boxes: VATReturnBox[];
  total_output_vat: number;
  input_boxes: VATReturnBox[];
  total_input_vat: number;
  net_vat_payable: number;
  /** Before VAT: no VAT charged and not marked zero-rated or exempt, so in no box. */
  untaxed_sales?: number;
  untaxed_purchases?: number;
  /** Box 1 split by the customer's region (VAT201 boxes 1a–1g for AE emirates). */
  output_by_region?: VATReturnRegionRow[];
  /** Input VAT split by the supplier's region — analysis, not an FTA box. */
  input_by_region?: VATReturnRegionRow[];
}

export interface AuditLogLine {
  id: string;
  created_at: string;
  user_id: string | null;
  user_email: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  old_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
}

/** phase138 — documents that carry an Activity panel. */
export type ActivityDocKind =
  | 'quote' | 'sales_order' | 'delivery_note' | 'invoice' | 'customer_payment' | 'credit_note'
  | 'purchase_order' | 'goods_receipt' | 'vendor_bill' | 'vendor_payment' | 'debit_note'
  | 'expense' | 'journal_entry' | 'stock_repack';

/** A document that followed from this one (shown as a line in its Activity). */
export interface ActivityFollowOn {
  kind: 'invoice' | 'sales_order' | 'delivery_note' | 'payment' | 'credit_note' | 'goods_receipt' | 'vendor_bill' | 'debit_note' | 'refund';
  doc_type: string;          // DocLink type
  doc_id: string;
  number: string;
  at: string;                // when it happened (ISO timestamp)
  user_id: string | null;    // who, when known
  amount: number | null;     // money moved by it, when it moves money
  currency: string | null;
  is_void: boolean;
}

export interface DocumentActivity {
  created_at: string | null;
  created_by: string | null;
  audit: AuditLogLine[];
  follow_ons: ActivityFollowOn[];
}

export interface ReversalTrailLine {
  original_entry_number: string;
  original_date: string;
  reversal_entry_number: string;
  reversal_date: string;
  amount: number;
  source_type: string;
  reversed_by: string;
}

export interface CashFlowSection {
  label: string;
  amount: number;
}

export interface CashFlowStatement {
  period_start: string;
  period_end: string;
  net_profit: number;
  operating_adjustments: CashFlowSection[];
  working_capital_changes: CashFlowSection[];
  net_operating: number;
  investing_activities: CashFlowSection[];
  net_investing: number;
  financing_activities: CashFlowSection[];
  net_financing: number;
  net_increase: number;
  opening_cash: number;
  closing_cash: number;
}

/** Phase 40 — one period's flow KPIs, net of VAT (total − tax). */
export interface DashboardPeriodStats {
  sales: number;           // confirmed invoices in the period
  sales_prev: number;      // same-length comparison period (for delta %)
  purchases: number;       // confirmed vendor bills in the period
  purchases_prev: number;
}

export interface OwnerDashboard {
  // ── Today snapshots ────────────────────────────────────────────────────
  today_sales_count: number;
  today_sales_amount: number;
  today_sales_amount_prev: number;     // yesterday's confirmed sales (for delta %)
  today_purchases_amount: number;      // confirmed vendor bills today
  today_purchases_amount_prev: number; // yesterday's confirmed bill total
  // ── Phase 40 — Today / This Month / This Year KPI periods ─────────────
  period_stats: {
    today: DashboardPeriodStats;
    month: DashboardPeriodStats;   // month-to-date vs same days last month
    year:  DashboardPeriodStats;   // year-to-date vs same period last year
    // Phase 97 — whatever range the period dropdown resolved to. The three
    // above are kept because they cost nothing (same fetched rows) and the
    // dashboard still falls back to them if a cached payload predates this.
    selected: DashboardPeriodStats;
  };
  /**
   * Phase 97 — what `selected` actually covers, and whether comparing it to
   * anything is meaningful.
   *
   * `has_prev` is false for All time: there is no earlier period to compare
   * against, so the KPI cards must show no delta rather than a fabricated
   * -100%.
   */
  selected_meta: {
    from: string;          // '' when unbounded (All time)
    to: string;
    prev_from: string;
    prev_to: string;
    has_prev: boolean;
  };
  /** Phase 97 — trend series for the selected range, bucketed to suit its span. */
  trend_selected: { date: string; sales: number; purchases: number }[];
  /** How to label trend_selected's x-axis. */
  trend_selected_mode: 'week' | 'month' | 'year' | 'range';
  // ── Snapshot totals (current value + value 30 days ago for delta) ─────
  inventory_value: number;
  inventory_value_prev: number;
  sku_count: number;
  sku_count_prev: number;
  outstanding_ar: number;
  outstanding_ar_prev: number;
  outstanding_ap: number;
  outstanding_ap_prev: number;
  cash_and_bank: number;
  // ── Lists & trends ────────────────────────────────────────────────────
  top_products: { product_id: string; name: string; qty: number; revenue: number }[];
  top_customers: { contact_id: string; name: string; sales: number }[];
  low_stock_count: number;
  overdue_invoices_count: number;
  /** 7-day trend (sales + purchases per day) */
  trend_7d: { date: string; sales: number; purchases: number }[];
  /** Phase 40 — daily trend for the current month */
  trend_month: { date: string; sales: number; purchases: number }[];
  /** Phase 40 — monthly trend for the current year (date = YYYY-MM-01) */
  trend_year: { date: string; sales: number; purchases: number }[];
  /** Recent inventory additions — latest products created */
  recent_inventory: { product_id: string; name: string; oe_number: string | null; sku: string; unit_code: string; quantity: number }[];
}

export interface InvariantResult {
  name: string;
  invariant: string;
  pass: boolean;
  difference?: number;
  [key: string]: unknown;
}

/** One malformed journal entry surfaced by find_malformed_jes. */
export interface MalformedJE {
  je_id: string;
  entry_number: string;
  date: string;
  source_type: string | null;
  source_id: string | null;
  header_debit: number;
  header_credit: number;
  body_debit: number;
  body_credit: number;
  delta_vs_header: number;
  delta_internal: number;
  problem: string;
}

/** Result of a one-click repair on a malformed JE. */
export interface RepairResult {
  status: 'repaired' | 'already_balanced' | 'partial';
  rows_added: number;
  new_body_debit: number;
  new_body_credit: number;
}

/** One customer's drift between AR-aging calc and GL 1200 (for B1). */
export interface ArMismatch {
  contact_id: string;
  contact_name: string;
  gl_balance: number;     // net DR on 1200 for this contact
  aging_balance: number;  // sum(invoices) - sum(allocations) - sum(CNs)
  difference: number;
}

/** One product's drift between latest stock-value and its txn-sum (for E1). */
export interface StockMismatch {
  product_id: string;
  product_name: string;
  sku: string;
  stock_value: number;   // sum(running_qty * MAC) latest per warehouse
  stock_txn_sum: number; // sum(qty * direction * unit_cost) all rows
  difference: number;
}

/**
 * AC-V2c — deferred-COGS repairs.
 *
 * Both RPCs default to a dry run and return the plan they WOULD apply, so the
 * operator sees the exact numbers before anything is written.
 */

/** One journal entry the deferred-COGS flush repair would post. */
export interface DeferredCogsRepairEntry {
  bill_id: string;
  date: string;
  amount: number;
  rows: number;
}
/** phase63 — flush_stranded_deferred_cogs. POSTS to the GL when applied. */
export interface DeferredCogsRepairResult {
  dry_run: boolean;
  total: number;
  entries: number;
  entries_posted: number;
  plan: DeferredCogsRepairEntry[];
}

/** One stock row the subledger repair would cost. */
export interface SubledgerRepairLine {
  company_id?: string | null;
  queue_id: string;
  stock_row_id: string;
  product_id: string;
  quantity: number;
  unit_cost: number;
  total_cost: number;
}
/** phase64/66 — repair_flushed_cogs_subledger. GL-NEUTRAL: posts nothing. */
export interface SubledgerRepairResult {
  dry_run: boolean;
  all_tenants?: boolean;
  rows: number;
  value: number;
  plan: SubledgerRepairLine[];
}

export interface SystemHealthAPI {
  check(company_id: string, as_of_date?: string): Promise<InvariantResult[]>;
  /** Lists the specific JEs that fail the JE_BAL invariant. */
  findMalformedJEs(company_id: string, as_of_date?: string): Promise<MalformedJE[]>;
  /** Surgical repair for a vendor_bill JE whose body is unbalanced. */
  repairVendorBillJE(je_id: string): Promise<RepairResult>;
  /** Per-customer AR drift table (for B1 failures). */
  findArMismatches(company_id: string, as_of_date?: string): Promise<ArMismatch[]>;
  /** Per-product stock value drift table (for E1 failures). */
  findStockMismatches(company_id: string, as_of_date?: string): Promise<StockMismatch[]>;

  /**
   * AC-V2c — sell-before-buy repairs, scoped to the signed-in user's company.
   *
   * Both must run inside an authenticated session: the RPCs resolve the tenant
   * from auth.uid(), and the flush repair composes post_journal_entry, which
   * needs a real user to stamp created_by.
   */

  /** GL-neutral: costs sale rows whose value the GL already recognised. */
  repairCogsSubledger(dry_run: boolean): Promise<SubledgerRepairResult>;
  /** POSTS Dr 5100 / Cr 1300 when applied — moves the P&L. Preview first. */
  repairStrandedDeferredCogs(dry_run: boolean): Promise<DeferredCogsRepairResult>;
}

// ── Phase 5 row types ─────────────────────────────────────────────────────────
export type PurchaseOrderRow = Tables['purchase_orders']['Row'];
export type PurchaseOrderItemRow = Tables['purchase_order_items']['Row'] & PackLineFields;
export type GoodsReceiptRow = Tables['goods_receipts']['Row'];
export type GoodsReceiptItemRow = Tables['goods_receipt_items']['Row'] & PackLineFields;
export type VendorBillRow = Tables['vendor_bills']['Row'];
export type VendorBillItemRow = Tables['vendor_bill_items']['Row'] & PackLineFields & { coa_account_id?: string | null };
export type DebitNoteRow = Tables['debit_notes']['Row'];

// Phase 5 insert / update types
export type PurchaseOrderInsert = Omit<Tables['purchase_orders']['Insert'], 'id' | 'created_at' | 'updated_at'>;
export type PurchaseOrderUpdate = Tables['purchase_orders']['Update'];
export type PurchaseOrderItemInsert = Omit<Tables['purchase_order_items']['Insert'], 'id' | 'created_at'> & PackLineFields;
export type GoodsReceiptInsert = Omit<Tables['goods_receipts']['Insert'], 'id' | 'created_at' | 'updated_at'>;
export type GoodsReceiptUpdate = Tables['goods_receipts']['Update'];
export type GoodsReceiptItemInsert = Omit<Tables['goods_receipt_items']['Insert'], 'id' | 'created_at'> & PackLineFields;
export type VendorBillInsert = Omit<Tables['vendor_bills']['Insert'], 'id' | 'created_at' | 'updated_at'>;
export type VendorBillUpdate = Tables['vendor_bills']['Update'];
export type VendorBillItemInsert = Omit<Tables['vendor_bill_items']['Insert'], 'id' | 'created_at'> & PackLineFields & { coa_account_id?: string | null };

// Phase 47 — itemized landed costs (freight, customs, insurance…). Standalone
// types (table not yet in generated database types).
export interface VendorBillLandedCostRow {
  id: string;
  company_id: string;
  bill_id: string;
  label: string;
  amount: number;
  credit_account_id: string;
  contact_id: string | null;
  sort_order: number;
  created_at: string;
}
export interface VendorBillLandedCostInsert {
  company_id: string;
  label: string;
  amount: number;
  credit_account_id: string;
  contact_id?: string | null;
  sort_order?: number;
}

// Phase 5 RPC result types
export interface GRNConfirmResult {
  grn_id: string;
  grn_number: string;
  je_id: string;
  entry_number: string;
}

export interface BillConfirmResult {
  bill_id: string;
  bill_number: string;
  je_id: string;
  entry_number: string;
}

export interface VendorPaymentConfirmResult {
  payment_id: string;
  payment_number: string;
  je_id: string;
  entry_number: string;
}

export interface ApplyVendorAdvanceResult {
  je_id: string;
  entry_number: string;
  payment_id: string;
  bill_id: string;
  amount: number;
}

// Phase 5 report types
export interface APAgingBucket {
  contact_id: string;
  contact_name: string;
  /** RPT-05 — open bills by how far past their due date, per bill. */
  current: number;
  days_31_60: number;
  days_61_90: number;
  over_90: number;
  total: number;
  /** The part of total that is past its due date, by any number of days; before credits. */
  overdue: number;
  /** Money we paid this supplier in advance (1400), not yet applied. */
  advance_credit: number;
  /** Confirmed debit notes not yet refunded or applied. */
  debit_note_credit: number;
  /** Cheques issued on their own (not through a payment): paid on account. */
  cheque_credit: number;
  /** total - advance_credit - debit_note_credit - cheque_credit. Negative means they owe us. */
  net_due: number;
}

// phase201 — India MSME payments report (msme_payment_report).
export type MsmeBillState = 'overdue' | 'paid_late' | 'not_due' | 'paid_on_time';
export interface MsmeBillRow {
  id: string; bill_number: string; supplier_bill_number: string | null;
  date: string; deadline: string; limit_days: number; has_terms: boolean;
  supplier_id: string; supplier: string; msme_category: 'micro' | 'small'; udyam_number: string | null;
  currency: string; total_amount: number; paid_on_time: number; paid_late: number;
  last_late_payment: string | null; unpaid: number;
  days_since_bill: number; days_overdue: number; days_late: number; state: MsmeBillState;
}
export interface MsmePaymentsReport {
  from: string; to: string; as_of: string;
  totals: { bills: number; overdue: number; not_due: number; paid_late: number; over_45_days: number };
  bills: MsmeBillRow[];
}

export interface APAgingReport {
  as_of_date: string;
  buckets: APAgingBucket[];
  total_current: number;
  total_31_60: number;
  total_61_90: number;
  total_over_90: number;
  grand_total: number;
}

export interface SupplierStatementLine {
  date: string;
  doc_type: string;
  doc_number: string;
  /** The source document's own number (INV-…, PAY-…); null for a plain journal.
   *  What a customer or supplier sees: doc_number is the internal journal number. */
  document_number?: string | null;
  /** Source document UUID for drill-down (null for plain manual JEs). */
  doc_id?: string | null;
  debit: number;
  credit: number;
  balance: number;
  /** Phase 12.52 — mirrors CustomerStatementLine fields. */
  source_type?: string;
  /** Reference and note from the source document (doc-details); null when none. */
  details?: string | null;
  is_reversed?: boolean;
  is_reversal?: boolean;
  /** Phase 12.54 — '2100' AP or '1400' Vendor Advances. */
  account_code?: string;
}

export interface SupplierStatement {
  contact_id: string;
  contact_name: string;
  from_date: string;
  to_date: string;
  opening_balance: number;
  lines: SupplierStatementLine[];
  closing_balance: number;
}

export interface GRNReconciliationLine {
  grn_id: string;
  grn_number: string;
  supplier_id: string;
  supplier_name: string;
  date: string;
  total_cost: number;
  billed_amount: number;
  unbilled_amount: number;
}

export interface GRNReconciliationReport {
  as_of_date: string;
  lines: GRNReconciliationLine[];
  total_accrual: number;
  total_billed: number;
  total_unbilled: number;
}

// ── Phase 5 APIs ──────────────────────────────────────────────────────────────

export interface PurchaseOrdersAPI {
  list(company_id: string, status?: string): Promise<PurchaseOrderRow[]>;
  getById(id: string): Promise<PurchaseOrderRow | null>;
  getItems(po_id: string): Promise<PurchaseOrderItemRow[]>;
  create(row: PurchaseOrderInsert, items: PurchaseOrderItemInsert[]): Promise<PurchaseOrderRow>;
  update(id: string, row: PurchaseOrderUpdate, items: PurchaseOrderItemInsert[]): Promise<void>;
  send(id: string): Promise<void>;
  close(id: string): Promise<void>;
  getNextNumber(company_id: string): Promise<string>;
  /**
   * Phase 12.47 — Convert a PO into a draft vendor bill.
   *
   * Reads the PO + items, creates a new vendor_bills row in 'draft'
   * status with the same supplier / currency / lines, then marks the
   * source PO as 'closed' so it doesn't show up in the open list.
   * The bill stays draft so the user can review supplier_bill_number,
   * due_date and warehouse before confirming.
   */
  convertToBill(po_id: string): Promise<VendorBillRow>;
}

export interface GoodsReceiptsAPI {
  list(company_id: string, status?: string): Promise<GoodsReceiptRow[]>;
  getById(id: string): Promise<GoodsReceiptRow | null>;
  getItems(grn_id: string): Promise<GoodsReceiptItemRow[]>;
  create(row: GoodsReceiptInsert, items: GoodsReceiptItemInsert[]): Promise<GoodsReceiptRow>;
  update(id: string, row: GoodsReceiptUpdate, items: GoodsReceiptItemInsert[]): Promise<void>;
  confirm(grn_id: string): Promise<GRNConfirmResult>;
  /** phase218 — reverse it on its own date; refused when goods are gone, billed, paid or locked. */
  void(id: string, reason?: string): Promise<void>;
  getNextNumber(company_id: string): Promise<string>;
}

/** Vendor bill + computed outstanding (total_amount minus sum of payment_allocations) */
export interface OpenVendorBill extends VendorBillRow {
  /** total − payments applied (incl. discount) − posted TDS (phase114). */
  outstanding: number;
  /** Posted, unreversed TDS withheld on this bill (0 outside India). */
  tds_withheld: number;
}

export interface VendorBillsAPI {
  list(company_id: string, status?: string): Promise<VendorBillRow[]>;
  getById(id: string): Promise<VendorBillRow | null>;
  getItems(bill_id: string): Promise<VendorBillItemRow[]>;
  /** Phase 47 — itemized landed-cost lines for a bill. */
  getLandedCosts(bill_id: string): Promise<VendorBillLandedCostRow[]>;
  create(row: VendorBillInsert, items: VendorBillItemInsert[], landedCosts?: VendorBillLandedCostInsert[]): Promise<VendorBillRow>;
  update(id: string, row: VendorBillUpdate, items: VendorBillItemInsert[], landedCosts?: VendorBillLandedCostInsert[]): Promise<void>;
  confirm(bill_id: string): Promise<BillConfirmResult>;
  /** phase218 — reverse it on its own date; refused when goods are gone, billed, paid or locked. */
  void(id: string, reason?: string): Promise<void>;
  /**
   * Re-open a CONFIRMED bill for editing: reverses its JE + stock rows and
   * sets status back to draft. Refuses if payments are applied or the bill
   * triggered a deferred-COGS flush. Re-confirm reposts everything.
   */
  edit(bill_id: string): Promise<void>;
  /** Hard-delete a DRAFT bill (and its items). Refuses if not draft —
   *  confirmed bills must be voided/reopened, never deleted. */
  deleteDraft(bill_id: string): Promise<void>;
  getNextNumber(company_id: string): Promise<string>;
  /**
   * Confirmed vendor bills for a supplier that still have a positive
   * outstanding balance. Mirror of InvoicesAPI.listOpenForContact.
   */
  listOpenForSupplier(company_id: string, supplier_id: string): Promise<OpenVendorBill[]>;
}

export interface VendorPaymentsAPI {
  list(company_id: string): Promise<PaymentRow[]>;
  getById(id: string): Promise<PaymentRow | null>;
  getAllocations(payment_id: string): Promise<PaymentAllocationRow[]>;
  create(row: PaymentInsert, allocations?: PaymentAllocationInsert[]): Promise<PaymentRow>;
  /**
   * Update a DRAFT vendor payment + replace its allocations atomically.
   * Server-side guards: refuses if status != 'draft', refuses if any
   * allocation doesn't belong to this supplier, refuses if total > amount.
   */
  update(id: string, row: Partial<PaymentInsert>, allocations?: PaymentAllocationInsert[]): Promise<PaymentRow>;
  confirm(payment_id: string): Promise<VendorPaymentConfirmResult>;
  /** Confirm a DRAFT vendor payment as an issued Post-Dated Cheque: posts to
   *  2450 PDC Payable (not bank) and creates a linked pdc_cheques record. */
  confirmAsPdc(payment_id: string, cheque: PdcChequeInput): Promise<ConfirmPdcResult>;
  applyAdvance(payment_id: string, bill_id: string, amount: number): Promise<ApplyVendorAdvanceResult>;
  /** Reopen a CONFIRMED vendor payment for editing: reverses its GL posting +
   *  advance applications, drops allocations, flips status back to 'draft'.
   *  Refuses if not confirmed, bank-reconciled, or in a locked period. */
  reopen(payment_id: string): Promise<void>;
  getNextNumber(company_id: string): Promise<string>;
}

// ── Phase 6 row types ─────────────────────────────────────────────────────────

export type StockTransferRow     = Tables['stock_transfers']['Row'];
export type StockTransferInsert  = Tables['stock_transfers']['Insert'];
export type StockTransferUpdate  = Tables['stock_transfers']['Update'];
export type StockTransferItemRow    = Tables['stock_transfer_items']['Row'];
export type StockTransferItemInsert = Tables['stock_transfer_items']['Insert'];

export type InventoryAdjustmentRow    = Tables['inventory_adjustments']['Row'];
export type InventoryAdjustmentInsert = Tables['inventory_adjustments']['Insert'];
export type InventoryAdjustmentUpdate = Tables['inventory_adjustments']['Update'];
export type AdjustmentItemRow    = Tables['inventory_adjustment_items']['Row'];
export type AdjustmentItemInsert = Tables['inventory_adjustment_items']['Insert'];

export type ProductSerialRow    = Tables['product_serials']['Row'];
export type ProductSerialInsert = Tables['product_serials']['Insert'];
export type ProductSerialUpdate = Tables['product_serials']['Update'];

// Phase 6 RPC result types
export interface TransferConfirmResult {
  transfer_id: string;
  transfer_number: string;
}

export interface AdjustmentConfirmResult {
  adjustment_id: string;
  adjustment_number: string;
  gain_je_id: string | null;
  loss_je_id: string | null;
  total_gain: number;
  total_loss: number;
}

// Phase 6 report types
export interface StockMovementLine {
  product_id: string;
  product_name: string;
  sku: string;
  warehouse_id: string;
  warehouse_name: string;
  date: string;
  movement_type: string;
  direction: number;
  quantity: number;
  unit_cost: number;
  running_qty: number;
  running_value: number;
  /** The document that caused this movement, so the ledger can link back
   *  to it. Null for a movement with no document behind it — an opening
   *  balance, or a row written before the column was populated. */
  related_doc_type: string | null;
  related_doc_id:   string | null;
}

export interface SlowMovingLine {
  product_id: string;
  product_name: string;
  sku: string;
  warehouse_id: string;
  warehouse_name: string;
  qty_on_hand: number;
  unit_cost: number;
  stock_value: number;
  last_movement_date: string | null;
  days_idle: number;
  aging_bucket: string;
}

export interface ReorderLine {
  product_id: string;
  product_name: string;
  sku: string;
  warehouse_id: string;
  warehouse_name: string;
  qty_on_hand: number;
  unit_cost: number;
  min_stock_level: number;
  shortage: number;
}

export interface StockAgingLine {
  product_id: string;
  product_name: string;
  sku: string;
  warehouse_id: string;
  warehouse_name: string;
  qty_on_hand: number;
  unit_cost: number;
  stock_value: number;
  last_movement_date: string | null;
  days_idle: number;
  aging_bucket: string;
}

export interface InventoryAdjustmentReportLine {
  adjustment_id: string;
  adjustment_number: string;
  date: string;
  warehouse_id: string;
  reason: string;
  total_gain: number;
  total_loss: number;
  net: number;
}

// ── Phase 6 APIs ──────────────────────────────────────────────────────────────

/** phase157 — one product made from others. */
export interface StockRepackRow {
  id: string; company_id: string; repack_number: string; date: string; warehouse_id: string;
  status: 'draft' | 'confirmed' | 'void'; output_product_id: string; output_quantity: number; notes: string | null;
  void_reason: string | null; voided_at: string | null; voided_by: string | null; created_by: string | null; created_at: string; updated_at: string;
}
export type StockRepackInput = Pick<StockRepackRow, 'company_id' | 'repack_number' | 'date' | 'warehouse_id' | 'output_product_id' | 'output_quantity' | 'notes'>;
export interface StockRepackItemRow { id: string; repack_id: string; kind: 'input' | 'waste'; product_id: string; quantity: number; sort_order: number }
export type StockRepackItemInput = Omit<StockRepackItemRow, 'id' | 'repack_id'>;
export interface StockRepackMovement { product_id: string; type: string; direction: number; quantity: number; total_cost: number; reversal_of_id: string | null }
export interface StockRepacksAPI {
  list(company_id: string): Promise<StockRepackRow[]>;
  getById(id: string): Promise<StockRepackRow | null>;
  getItems(repack_id: string): Promise<StockRepackItemRow[]>;
  /** What it moved, at the actual cost (the stock ledger's own rows). */
  getMovements(repack_id: string): Promise<StockRepackMovement[]>;
  create(row: StockRepackInput, items: StockRepackItemInput[]): Promise<StockRepackRow>;
  update(id: string, row: StockRepackInput, items: StockRepackItemInput[]): Promise<void>;
  deleteDraft(id: string): Promise<void>;
  confirm(id: string): Promise<void>;
  void(id: string, reason?: string): Promise<void>;
  getNextNumber(company_id: string): Promise<string>;
}

export interface StockTransfersAPI {
  list(company_id: string, status?: string): Promise<StockTransferRow[]>;
  getById(id: string): Promise<StockTransferRow | null>;
  getItems(transfer_id: string): Promise<StockTransferItemRow[]>;
  create(row: StockTransferInsert, items: StockTransferItemInsert[]): Promise<StockTransferRow>;
  update(id: string, row: StockTransferUpdate, items: StockTransferItemInsert[]): Promise<void>;
  confirm(transfer_id: string): Promise<TransferConfirmResult>;
  /** phase218 — reverse it on its own date; refused when goods are gone, billed, paid or locked. */
  void(id: string, reason?: string): Promise<void>;
  getNextNumber(company_id: string): Promise<string>;
}

export interface InventoryAdjustmentsAPI {
  list(company_id: string, status?: string): Promise<InventoryAdjustmentRow[]>;
  getById(id: string): Promise<InventoryAdjustmentRow | null>;
  getItems(adjustment_id: string): Promise<AdjustmentItemRow[]>;
  create(row: InventoryAdjustmentInsert, items: AdjustmentItemInsert[]): Promise<InventoryAdjustmentRow>;
  /** A draft's header and lines; a posted one is not changed. */
  update(id: string, row: InventoryAdjustmentInsert, items: AdjustmentItemInsert[]): Promise<void>;
  confirm(adjustment_id: string): Promise<AdjustmentConfirmResult>;
  /** phase218 — reverse it on its own date; refused when goods are gone, billed, paid or locked. */
  void(id: string, reason?: string): Promise<void>;
  getNextNumber(company_id: string): Promise<string>;
}

export interface ProductSerialsAPI {
  listByProduct(company_id: string, product_id: string): Promise<ProductSerialRow[]>;
  listByWarehouse(company_id: string, warehouse_id: string, status?: string): Promise<ProductSerialRow[]>;
  create(row: ProductSerialInsert): Promise<ProductSerialRow>;
  updateStatus(id: string, status: string): Promise<void>;
}

// ── Phase 7 row types ─────────────────────────────────────────────────────────

export type PosSessionRow = Tables['pos_sessions']['Row'];

// Phase 7 RPC result types
export interface OpenSessionResult {
  session_id:     string;
  session_number: string;
  warehouse_id:   string;
  opening_cash:   number;
  opened_at:      string;
}

export interface CloseSessionResult {
  session_id:          string;
  session_number:      string;
  opening_cash:        number;
  cash_sales:          number;
  expected_cash:       number;
  counted_cash:        number;
  variance:            number;
  total_sales_amount:  number;
  total_sales_count:   number;
}

export interface PosSaleResult {
  invoice_id:     string;
  invoice_number: string;
  total_amount:   number;
}

// Phase 7 report types
export interface POSSessionReportLine {
  session_id:          string;
  session_number:      string;
  opened_at:           string;
  closed_at:           string | null;
  warehouse_id:        string;
  warehouse_name:      string;
  opening_cash:        number;
  total_sales_amount:  number;
  total_sales_count:   number;
  closing_cash_counted: number | null;
  cash_variance:        number | null;
  status:              string;
}

export interface DailySalesSummaryLine {
  date:         string;
  cash_total:   number;
  card_total:   number;
  credit_total: number;
  grand_total:  number;
  invoice_count: number;
}

// Phase 7 POS cart item (sent to confirm_pos_sale RPC)
export interface POSSaleItem {
  product_id:       string;
  description:      string;
  quantity:         number;
  unit_price:       number;
  discount_percent: number;
  tax_rate:         number;
  /** phase155 — sold in this pack; the server checks it and moves the base quantity. */
  product_unit_id?: string;
}

// Phase 7 API
export interface PosAPI {
  openSession(warehouse_id: string, opening_cash: number): Promise<OpenSessionResult>;
  getOpenSession(company_id: string): Promise<PosSessionRow | null>;
  closeSession(session_id: string, counted_cash: number, variance_reason?: string): Promise<CloseSessionResult>;
  confirmSale(
    session_id: string,
    items: POSSaleItem[],
    payment_method: 'cash' | 'card' | 'credit',
    customer_id?: string | null,
    notes?: string
  ): Promise<PosSaleResult>;
  getSessionSales(session_id: string): Promise<InvoiceRow[]>;
  listSessions(company_id: string, params?: { status?: string; date_from?: string; date_to?: string }): Promise<PosSessionRow[]>;
  getPOSSessionReport(company_id: string, params?: { date_from?: string; date_to?: string }): Promise<POSSessionReportLine[]>;
  getDailySalesSummary(company_id: string, params: { date_from: string; date_to: string }): Promise<DailySalesSummaryLine[]>;
}

// ── Phase 9 row types ─────────────────────────────────────────────────────────
export type CreditNoteRow     = Tables['credit_notes']['Row'] & {
  /** R4b (phase88) — a charge kept OUT of the credit, entered INCLUSIVE
   *  of tax. */
  restocking_fee?: number | null;
};
export type CreditNoteItemRow = Tables['credit_note_items']['Row'] & PackLineFields & {
  /** R2b — the invoice line this came from. The over-return guard
   *  (v_invoice_line_returnable) counts these, so a credit note against an
   *  invoice cannot give back more than was sold. Null on a standalone note:
   *  a rebate or goodwill credit has no source line. */
  invoice_item_id?:      string | null;
  /** P3 — where the goods physically go back. Null means the note's own
   *  warehouse. Already in the database since phase83. */
  restock_warehouse_id?: string | null;
  /** R4a (phase88) — 'damaged' goods restock and are then written off. */
  condition?:            'resellable' | 'damaged' | null;
};
export type CreditNoteInsert  = Omit<Tables['credit_notes']['Insert'], 'id' | 'created_at' | 'updated_at'> & {
  /** R4b (phase88) — a charge kept OUT of the credit, entered INCLUSIVE
   *  of tax. The note still reverses the sale in full. */
  restocking_fee?: number;
};
export type CreditNoteUpdate  = Tables['credit_notes']['Update'] & {
  /** As on CreditNoteInsert. 0 clears a fee an earlier save had entered. */
  restocking_fee?: number | null;
};
export type CreditNoteItemInsert = Omit<Tables['credit_note_items']['Insert'], 'id' | 'created_at'> & PackLineFields & {
  /** R2b — the invoice line this came from. The over-return guard
   *  (v_invoice_line_returnable) counts these, so a credit note against an
   *  invoice cannot give back more than was sold. Null on a standalone note:
   *  a rebate or goodwill credit has no source line. */
  invoice_item_id?:      string | null;
  /** P3 — where the goods physically go back. Null means the note's own
   *  warehouse. Already in the database since phase83. */
  restock_warehouse_id?: string | null;
  /** R4a (phase88) — 'damaged' goods restock and are then written off. */
  condition?:            'resellable' | 'damaged' | null;
};

export type SalesReturnRow     = Tables['sales_returns']['Row'] & { restocking_fee?: number | null };
export type SalesReturnItemRow = Tables['sales_return_items']['Row'] & {
  /** R2b — the invoice line this came from. Optional because a
   *  row saved before phase 72 genuinely carries null. */
  invoice_item_id?: string | null;
  /** P3 — phase 83. Null means the document's own warehouse. */
  restock_warehouse_id?: string | null;
};
export type SalesReturnInsert  = Omit<Tables['sales_returns']['Insert'], 'id' | 'created_at' | 'updated_at'> & {
  /** R4b — amount kept out of the credit, INCLUSIVE of tax. The credit note
   *  still reverses the sale in full; post_sales_return_fee claws this back
   *  as Dr 1200 / Cr 2200 + Cr 4200. */
  restocking_fee?: number;
};
export type SalesReturnUpdate  = Tables['sales_returns']['Update'] & {
  /** R4b — as on SalesReturnInsert. 0 clears a fee that an earlier save had entered. */
  restocking_fee?: number | null;
};
export type SalesReturnItemInsert = Omit<Tables['sales_return_items']['Insert'], 'id' | 'created_at'> & {
  /** R2a — the invoice line this came from. Without it the return cannot be
   *  priced, counted against what's already been returned, or even proven to
   *  have been sold. Required in practice by confirm_sales_return. */
  invoice_item_id?: string | null;
};

/**
 * R2a — how much of one invoice line is still returnable.
 * Backed by v_invoice_line_returnable, which counts CONFIRMED credit notes
 * only: a draft has returned nothing and a void has been reversed.
 */
export interface ReturnableLine {
  invoice_item_id: string;
  invoice_id:      string;
  product_id:      string | null;
  qty_sold:        number;
  qty_returned:    number;
  qty_returnable:  number;
}

/**
 * R2c — how much of one vendor-bill line is still returnable.
 * Backed by v_bill_line_returnable (CONFIRMED debit notes only).
 */
export interface ReturnableBillLine {
  vendor_bill_item_id: string;
  bill_id:             string;
  product_id:          string | null;
  qty_billed:          number;
  qty_returned:        number;
  qty_returnable:      number;
}

export type DebitNoteItemRow = Tables['debit_note_items']['Row'] & PackLineFields & {
  /** R2c — the bill line this returns. v_bill_line_returnable counts
   *  these, so it is what caps a return at what was actually billed. */
  vendor_bill_item_id?:  string | null;
  /** P3 / Z6 — which warehouse the goods leave from. Null = the note's own.
   *  In the database since phase83. */
  restock_warehouse_id?: string | null;
};
export type DebitNoteInsert     = Omit<Tables['debit_notes']['Insert'], 'id' | 'created_at' | 'updated_at'>;
export type DebitNoteUpdate     = Tables['debit_notes']['Update'];
export type DebitNoteItemInsert = Omit<Tables['debit_note_items']['Insert'], 'id' | 'created_at'> & PackLineFields & {
  /** R2c — the bill line this returns, when there is one. OPTIONAL by design:
   *  a debit note legitimately carries lines that were never on the bill (a
   *  freight adjustment, a short-shipment claim) and may have no linked bill at
   *  all. Lines that DO name one are capped at what remains returnable. */
  vendor_bill_item_id?: string | null;
  /** P3 / Z6 — which warehouse the goods leave from. Null = the note's own.
   *  In the database since phase83. */
  restock_warehouse_id?: string | null;
};

// Phase 9 RPC result types
export interface CreditNoteConfirmResult {
  credit_note_id:     string;
  credit_note_number: string;
  journal_entry_id:   string;
  entry_number:       string;
}
export interface DebitNoteConfirmResult {
  debit_note_id:     string;
  debit_note_number: string;
  journal_entry_id:  string;
  entry_number:      string;
}

// Phase 9 API interfaces
export interface CreditNotesAPI {
  list(company_id: string, params?: { status?: string; contact_id?: string; date_from?: string; date_to?: string }): Promise<CreditNoteRow[]>;
  getById(id: string): Promise<CreditNoteRow | null>;
  getItems(credit_note_id: string): Promise<CreditNoteItemRow[]>;
  /** Z1 — what is still returnable per line of an invoice. The same view
   *  the sales return used, and it already counts credit_note_items rather
   *  than returns, so the cap transfers unchanged. */
  getReturnableLines(invoice_id: string): Promise<ReturnableLine[]>;
  create(row: CreditNoteInsert, items: CreditNoteItemInsert[]): Promise<CreditNoteRow>;
  update(id: string, row: CreditNoteUpdate, items: CreditNoteItemInsert[]): Promise<void>;
  confirm(id: string): Promise<CreditNoteConfirmResult>;
  void(id: string, reason?: string): Promise<void>;
  /** Phase 34 — reverse a confirmed note + reopen as draft (edit-after-confirm). */
  reopen(id: string): Promise<void>;
  getNextNumber(company_id: string): Promise<string>;
}

export interface SalesReturnsAPI {
  list(company_id: string, params?: { status?: string; date_from?: string; date_to?: string }): Promise<SalesReturnRow[]>;
  getById(id: string): Promise<SalesReturnRow | null>;
  getItems(sales_return_id: string): Promise<SalesReturnItemRow[]>;
  create(row: SalesReturnInsert, items: SalesReturnItemInsert[]): Promise<SalesReturnRow>;
  /** R5 — replace a DRAFT return's header + items in place. There was no
   *  update path at all, so saving an already-saved draft called create()
   *  again: a fresh return_number, a second document, and the original left
   *  behind holding its old values. Refuses anything that is not a draft, and
   *  never reissues return_number. */
  update(id: string, row: SalesReturnUpdate, items: SalesReturnItemInsert[]): Promise<void>;
  /** R2a — returnable quantity per line of the linked invoice. The importer
   *  offers only what is left, and confirm_sales_return enforces the same
   *  number server-side. */
  getReturnableLines(invoice_id: string): Promise<ReturnableLine[]>;
  /** Phase 33 — post the return by generating + confirming a linked credit note (GL + restock). */
  confirm(id: string): Promise<{ credit_note_id: string; credit_note_number: string }>;
  void(id: string, reason?: string): Promise<void>;
  /** Phase 34 — reverse a confirmed return (void its credit note) + reopen as draft. */
  reopen(id: string): Promise<void>;
  /**
   * Draft only — a draft return has never posted, so a hard delete is safe and
   * leaves nothing behind. Matches the rule the rest of the app follows:
   * draft -> Delete, confirmed -> Void (which reverses the GL).
   */
  deleteDraft(id: string): Promise<void>;
  getNextNumber(company_id: string): Promise<string>;
}

// ── R3 — Purchase Returns ───────────────────────────────────────────────────

export interface PurchaseReturnRow {
  id:             string;
  company_id:     string;
  return_number:  string;
  bill_id:        string;
  date:           string;
  warehouse_id:   string | null;
  /** Set once confirmed; the debit note is what actually posts. */
  debit_note_id:  string | null;
  reason:         string | null;
  status:         'draft' | 'confirmed' | 'void';
  notes:          string | null;
  created_at:     string;
  updated_at:     string;
}

export interface PurchaseReturnItemRow {
  id:                   string;
  purchase_return_id:   string;
  /** The bill line this returns. confirm_purchase_return refuses without it. */
  vendor_bill_item_id:  string | null;
  product_id:           string | null;
  qty_returned:         number;
  condition:            'resellable' | 'damaged' | null;
  restock_warehouse_id: string | null;
  unit_cost:            number | null;
  created_at:           string;
}

export type PurchaseReturnInsert =
  Omit<PurchaseReturnRow, 'id' | 'created_at' | 'updated_at' | 'debit_note_id'> &
  { debit_note_id?: string | null };

export type PurchaseReturnItemInsert =
  Omit<PurchaseReturnItemRow, 'id' | 'created_at' | 'purchase_return_id' | 'condition'> &
  {
    purchase_return_id?: string;
    /** P2 — optional, and no longer written by the editor. The column stays
     *  (data is never dropped) but nothing reads it: goods going back to a
     *  supplier are credited by that supplier, so no value is destroyed
     *  whatever state they are in — phase 80's conclusion. On the SALES side
     *  the same field drives the 6700 write-off and is still required. */
    condition?: 'resellable' | 'damaged' | null;
  };

export interface PurchaseReturnsAPI {
  list(company_id: string): Promise<PurchaseReturnRow[]>;
  getById(id: string): Promise<PurchaseReturnRow | null>;
  getItems(purchase_return_id: string): Promise<PurchaseReturnItemRow[]>;
  create(row: PurchaseReturnInsert, items: PurchaseReturnItemInsert[]): Promise<PurchaseReturnRow>;
  /** Builds a debit note and posts it through confirm_debit_note. */
  confirm(id: string): Promise<{ debit_note_id: string; debit_note_number: string }>;
  /** Reverses the debit note and marks the return void. */
  void(id: string, reason?: string): Promise<void>;
  /** Draft only — mirror of the sales side. */
  deleteDraft(id: string): Promise<void>;
  /** Reverses the debit note and returns the document to draft. */
  reopen(id: string): Promise<void>;
  getNextNumber(company_id: string): Promise<string>;
}

export interface DebitNotesAPI {
  /** R2c — returnable quantity per line of a vendor bill. */
  getReturnableBillLines(bill_id: string): Promise<ReturnableBillLine[]>;
  list(company_id: string, params?: { status?: string; supplier_id?: string; date_from?: string; date_to?: string }): Promise<DebitNoteRow[]>;
  getById(id: string): Promise<DebitNoteRow | null>;
  getItems(debit_note_id: string): Promise<DebitNoteItemRow[]>;
  create(row: DebitNoteInsert, items: DebitNoteItemInsert[]): Promise<DebitNoteRow>;
  update(id: string, row: DebitNoteUpdate, items: DebitNoteItemInsert[]): Promise<void>;
  confirm(id: string): Promise<DebitNoteConfirmResult>;
  void(id: string, reason?: string): Promise<void>;
  /** Phase 34 — reverse a confirmed note + reopen as draft (edit-after-confirm). */
  reopen(id: string): Promise<void>;
  getNextNumber(company_id: string): Promise<string>;
}

// ── Phase 8 row types ─────────────────────────────────────────────────────────
export type BankTransferRow = Tables['bank_transfers']['Row'];
export type BankTransferInsert = Omit<Tables['bank_transfers']['Insert'], 'id' | 'created_at' | 'updated_at'>;
export type BankTransferUpdate = Tables['bank_transfers']['Update'];

/** phase104 / phase204 columns. */
export interface ExpenseLinkFields { project_id?: string | null; related_contact_id?: string | null }
export type ExpenseRow = Tables['expenses']['Row'] & ExpenseLinkFields;
export type ExpenseInsert = Omit<Tables['expenses']['Insert'], 'id' | 'created_at' | 'updated_at'>;

/** phase204 — an expense line marked to charge to a customer, not yet on a live invoice. */
export interface ChargeableExpenseLine {
  expense_item_id: string;
  expense_id: string;
  expense_number: string;
  date: string;
  description: string | null;
  /** Expense category name, for the invoice line text. */
  account_name: string | null;
  /** Net of tax: what is charged on, before the invoice's own tax. */
  line_subtotal: number;
}

/** phase204 — an expense linked to a contact (related to, paid to, or charged to). */
export interface RelatedExpense {
  id: string;
  expense_number: string;
  date: string;
  status: string;
  description: string | null;
  total_amount: number;
  /** How it relates: 'related' (tagged), 'supplier' (paid to them). */
  link: 'related' | 'supplier';
  /** Sum of the lines marked to charge to this contact. */
  charge_amount: number;
  /** Invoice numbers those lines are charged on (live invoices only). */
  charged_on: string[];
}
export type ExpenseUpdate = Tables['expenses']['Update'];

// Phase 13.01 — expense_items child rows. Declared by hand (not yet in the
// generated database types) until the next supabase gen types run.
export interface ExpenseItemRow {
  id: string;
  expense_id: string;
  sort_order: number;
  expense_account_id: string;
  description: string | null;
  quantity: number;
  unit_amount: number;
  tax_rate: number;
  tax_amount: number;
  line_subtotal: number;
  line_total: number;
  is_billable: boolean;
  customer_id: string | null;
  billed_invoice_id: string | null;
  billed_invoice_item_id: string | null;
  created_at: string;
  updated_at: string;
}

export type ExpenseItemInsert = Omit<ExpenseItemRow,
  'id' | 'expense_id' | 'created_at' | 'updated_at' |
  'billed_invoice_id' | 'billed_invoice_item_id'
>;

export type PDCChequeRow = Tables['pdc_cheques']['Row'];
export type PDCChequeInsert = Omit<Tables['pdc_cheques']['Insert'], 'id' | 'created_at' | 'updated_at'>;

// Phase 8 result types
export interface BankTransferConfirmResult { transfer_id: string; journal_entry_id: string }
export interface ExpenseConfirmResult { expense_id: string; journal_entry_id: string }
export interface CreatePDCResult { pdc_id: string; pdc_number: string; journal_entry_id: string }
export interface PDCActionResult { pdc_id: string; status: string; journal_entry_id?: string }

// Phase 8 report line types
export interface DailyCashLine {
  account_id:       string;
  account_code:     string;
  account_name:     string;
  opening_balance:  number;
  total_in:         number;
  total_out:        number;
  closing_balance:  number;
}
export interface BankReconLine {
  date:             string;
  je_number:        string;
  source_type:      string;
  description:      string;
  debit:            number;
  credit:           number;
  running_balance:  number;
}

// ── Phase 12.12: Bank Reconciliation ─────────────────────────────────────
export interface BankReconciliationRow {
  id:                          string;
  company_id:                  string;
  bank_account_id:             string;
  statement_end_date:          string;
  statement_closing_balance:   number;
  reconciled_book_balance:     number;
  outstanding_amount:          number;
  line_count:                  number;
  notes:                       string | null;
  status:                      'open' | 'locked';
  created_at:                  string;
  created_by:                  string | null;
  locked_at:                   string | null;
  locked_by:                   string | null;
}

/**
 * A general_ledger line eligible for bank reconciliation:
 * those posted to the bank account's COA, up to the statement end date.
 */
export interface ReconGlLine {
  id:                  string;          // general_ledger.id
  date:                string;
  je_number:           string;
  source_type:         string;
  source_id:           string | null;
  related_doc_type:    string | null;
  related_doc_id:      string | null;
  description:         string | null;
  /** Who / reference / note from the source document (doc-details). */
  details?:            string | null;
  debit:               number;
  credit:              number;
  reconciliation_id:   string | null;
  /** Its entry was reversed, or is the reversal: the two cancel out. */
  reversed?:           boolean;
}

export interface BankReconciliationSaveInput {
  company_id:                  string;
  bank_account_id:             string;
  statement_end_date:          string;
  statement_closing_balance:   number;
  gl_line_ids:                 string[];
  notes?:                      string | null;
  lock?:                       boolean;
}

export interface BankReconciliationsAPI {
  /** List recon headers, optionally filtered by bank account. Most recent first. */
  list(company_id: string, bank_account_id?: string): Promise<BankReconciliationRow[]>;
  getById(id: string): Promise<BankReconciliationRow | null>;
  /**
   * GL lines on the bank account's COA up to the statement end date.
   * Includes:
   *   - all unreconciled lines (reconciliation_id IS NULL), and
   *   - lines already reconciled UNDER THIS recon (so editing works)
   * Caller can also opt into including all reconciled lines for an audit view.
   */
  listGlLines(
    company_id: string,
    bank_account_id: string,
    up_to_date: string,
    opts?: { reconciliation_id?: string; include_all_reconciled?: boolean }
  ): Promise<ReconGlLine[]>;
  /** What reconciliations ending before `date` add up to (phase220). */
  reconciledBefore(bank_account_id: string, date: string): Promise<number>;
  save(input: BankReconciliationSaveInput): Promise<BankReconciliationRow>;
  delete(id: string): Promise<void>;
  /**
   * IDs of payments that have at least one general_ledger line reconciled
   * (their bank-account GL line is matched against a bank statement).
   * Used by payment lists/editors to show a "Reconciled" badge.
   * Single batched query — far cheaper than per-row joins.
   */
  listReconciledPaymentIds(company_id: string): Promise<string[]>;
}

// Phase 8 API interfaces
export interface BankTransfersAPI {
  list(company_id: string, params?: { status?: string; date_from?: string; date_to?: string }): Promise<BankTransferRow[]>;
  getById(id: string): Promise<BankTransferRow>;
  create(data: BankTransferInsert): Promise<BankTransferRow>;
  update(id: string, data: BankTransferUpdate): Promise<BankTransferRow>;
  confirm(id: string): Promise<BankTransferConfirmResult>;
  void(id: string, reason?: string): Promise<void>;
  /** Phase 39 — Edit a CONFIRMED transfer: reverse the posting + back to draft. */
  reopen(id: string): Promise<void>;
  getNextNumber(company_id: string): Promise<string>;
}

export interface ExpensesAPI {
  list(company_id: string, params?: { status?: string; date_from?: string; date_to?: string }): Promise<ExpenseRow[]>;
  getById(id: string): Promise<ExpenseRow>;
  create(data: ExpenseInsert): Promise<ExpenseRow>;
  update(id: string, data: ExpenseUpdate): Promise<ExpenseRow>;
  confirm(id: string): Promise<ExpenseConfirmResult>;
  void(id: string, reason?: string): Promise<void>;
  getNextNumber(company_id: string): Promise<string>;
  // ── Phase 13.01 — multi-line items ─────────────────────────────────────
  /** Load child line items for an expense, ordered by sort_order. */
  getItems(expense_id: string): Promise<ExpenseItemRow[]>;
  /** Replace the full set of line items for an expense in one go.
   *  Pattern matches invoices.updateWithItems: delete-then-insert under a
   *  single client call so the DB never sees partial state. */
  replaceItems(expense_id: string, items: ExpenseItemInsert[]): Promise<void>;
  /** Phase 14.14q — atomic header + items save. Replaces the two-call
   *  pattern (create/update header → replaceItems) with a single RPC so a
   *  failed item-replace rolls the header insert/update back too. Pass
   *  `id: null` for create, `id` for update. */
  saveWithItems(input: { id: string | null; header: ExpenseInsert; items: ExpenseItemInsert[] }): Promise<string>;
  /** Phase 21b — spend grouped by expense account, confirmed expenses only.
   *  Backs the "Top categories" bento tile. Sorted highest-spend first;
   *  account names are resolved by the caller from its CoA query. */
  categoryBreakdown(company_id: string): Promise<Array<{ account_id: string; amount: number }>>;
  /** Phase 25 — reverse a confirmed expense's posting and reopen it as a draft
   *  for editing + re-confirm (mirrors the payment reopen pattern). */
  reopen(id: string): Promise<void>;
  /** phase204 — expense_item_id → number of the live (not void) invoice charging it. */
  chargedOn(expense_item_ids: string[]): Promise<Record<string, { invoice_id: string; invoice_number: string }>>;
  /** phase204 — confirmed expense lines marked to charge to this customer and not yet on a live invoice. */
  listChargeable(company_id: string, customer_id: string): Promise<ChargeableExpenseLine[]>;
  /** phase204 — expenses tagged to, paid to, or charged to this contact, newest first. */
  listRelated(company_id: string, contact_id: string): Promise<RelatedExpense[]>;
  /** phase204 — confirmed expenses in the period grouped by their "Related to" contact. */
  byRelatedContact(company_id: string, from: string, to: string): Promise<ExpensesByContactLine[]>;
}

/** phase204 — one row of the Expenses by customer / supplier report. */
export interface ExpensesByContactLine {
  contact_id: string;
  contact_name: string;
  contact_type: string;
  expense_count: number;
  /** Net of tax: the cost to the business. */
  cost: number;
  /** Lines marked to charge and on a live invoice. */
  charged: number;
  /** Lines marked to charge, not on an invoice yet. */
  to_charge: number;
}

export interface PDCCreateParams {
  type:                'received' | 'issued';
  contact_id:          string;
  cheque_number:       string;
  bank_name?:          string;
  amount:              number;
  currency:            string;
  issue_date:          string;
  due_date:            string;
  deposit_account_id?: string;
  linked_payment_id?:  string;
  is_advance?:         boolean;
  notes?:              string;
}

export interface PDCChequesAPI {
  list(company_id: string, params?: { type?: 'received' | 'issued'; status?: string; date_from?: string; date_to?: string }): Promise<PDCChequeRow[]>;
  getById(id: string): Promise<PDCChequeRow>;
  create(params: PDCCreateParams): Promise<CreatePDCResult>;
  deposit(pdc_id: string): Promise<PDCActionResult>;
  clear(pdc_id: string, deposit_account_id?: string): Promise<PDCActionResult>;
  bounce(pdc_id: string): Promise<PDCActionResult>;
  cancel(pdc_id: string): Promise<PDCActionResult>;
}

// ── Root adapter ──────────────────────────────────────────────────────────────
// ── Public API keys (Phase 49) ──────────────────────────────────────────────
export type ApiScope = 'read' | 'write:contacts' | 'write:orders';
export interface ApiKeyRow {
  id: string;
  name: string;
  key_prefix: string;      // shown in the UI, e.g. sk_live_ab12cd34
  scopes: string[];
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
  expires_at: string | null;
}
export interface ApiKeysAPI {
  /** Whether the company's plan includes API access (paid gate). */
  hasApiAccess(): Promise<boolean>;
  /** Keys for the current company — never returns the secret. */
  list(): Promise<ApiKeyRow[]>;
  /** Generates the secret in the browser; returns the raw key ONCE (store it now). */
  create(name: string, scopes: ApiScope[]): Promise<{ id: string; api_key: string }>;
  /** Soft-revoke a key (keeps the row for audit). */
  revoke(id: string): Promise<void>;
}

// ── Global v1 — company configuration (draft migration global01) ───────────
/** One row per company. No row = a company set up before Global v1 (legacy). */
export interface CompanyConfigurationRow {
  company_id: string;
  taxonomy_version: string;
  activity_keys: string[];
  primary_activity_key: string;
  enabled_modules: string[];
  configured_by: string | null;
  created_at: string;
  updated_at: string;
}
export interface CompanyConfigurationSave {
  taxonomy_version: string;
  activity_keys: string[];
  primary_activity_key: string;
  enabled_modules: string[];
}
/** phase155 — packs of a product (BOX = 12 PCS). Empty while the feature is off. */
export type PackDocType = 'sales_order' | 'sales_quote' | 'invoice' | 'credit_note' | 'purchase_order' | 'goods_receipt' | 'vendor_bill' | 'debit_note';
export type ProductUnitInput = Pick<ProductUnitRow,
  'name' | 'name_ar' | 'factor' | 'selling_price' | 'purchase_price' | 'barcode' | 'for_sales' | 'for_purchases' | 'is_active' | 'sort_order'>;
export interface ProductUnitsAPI {
  list(company_id: string): Promise<ProductUnitRow[]>;
  listForProduct(product_id: string): Promise<ProductUnitRow[]>;
  /** Needs inventory.write (RLS); the database checks every rule again. */
  create(row: ProductUnitInput & { company_id: string; product_id: string }): Promise<ProductUnitRow>;
  update(id: string, row: Partial<ProductUnitInput>): Promise<void>;
  /** Only a pack no document has used; otherwise switch it off. */
  remove(id: string): Promise<void>;
  /** Activity: the signed-in user accepted this document's pack quantities. */
  recordAcceptance(doc_type: PackDocType, doc_id: string): Promise<void>;
}

/** phase153 — which optional inventory features the company shows. */
/** phase203 — the stored row: switches plus the industry product fields turned off. */
export type InventorySettingsRow = Partial<InventorySettings> & { hidden_product_fields?: string[] | null };

export interface InventorySettingsAPI {
  /** The company's saved switches, or null (every feature on). */
  get(company_id: string): Promise<InventorySettingsRow | null>;
  /** Needs settings.write (RLS). Only the keys given are written. */
  save(company_id: string, settings: Partial<InventorySettingsRow>): Promise<void>;
}

export interface CompanyConfigurationAPI {
  /** The caller's company configuration, or null for a legacy company (read it with legacyConfiguration()). */
  get(company_id: string): Promise<CompanyConfigurationRow | null>;
  /** Writes the caller's own company through save_company_configuration (needs settings.write). */
  save(input: CompanyConfigurationSave): Promise<void>;
  /**
   * Global v1 Phase 3 — whether the company has any journal entry or stock
   * movement. Once it does, global02 refuses changes to currency, financial
   * year, costing method and country; the wizard shows them locked.
   */
  hasTransactions(company_id: string): Promise<boolean>;
}

// ── Global v1 Phase 6 — branches (global03) ────────────────────────────────
/** A company location. Every warehouse belongs to one; exactly one is the default Head Office. */
export interface BranchRow {
  id: string;
  company_id: string;
  code: string;
  name: string;
  name_ar: string | null;
  address: string | null;
  is_default: boolean;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}
export type BranchInsert = Pick<BranchRow, 'company_id' | 'code' | 'name'> & Partial<Pick<BranchRow, 'name_ar' | 'address' | 'is_active'>>;
export type BranchUpdate = Partial<Pick<BranchRow, 'name' | 'name_ar' | 'address' | 'is_active'>>;
/** A user's branch assignment. It restricts access only for a user whose
 *  branch_access is 'restricted' while the company's enforcement is on (global06). */
export interface ProfileBranchRow { company_id: string; profile_id: string; branch_id: string }
export interface BranchesAPI {
  /** All branches of the company, default first. Empty on a database without global03. */
  list(company_id: string): Promise<BranchRow[]>;
  create(row: BranchInsert): Promise<BranchRow>;
  update(id: string, row: BranchUpdate): Promise<void>;
  /** Moves a warehouse to a branch of the same company (needs settings.write). */
  assignWarehouse(warehouse_id: string, branch_id: string): Promise<void>;
  listAssignments(company_id: string): Promise<ProfileBranchRow[]>;
  /** Replaces a user's branch assignments (needs users.manage). */
  setAssignments(company_id: string, profile_id: string, branch_ids: string[]): Promise<void>;
  /** global06: is the signed-in user branch-restricted right now? (the database's own
   *  _branch_restricted(); false on a database without global06) */
  isRestricted(): Promise<boolean>;
  /** global06: admin only (trigger-enforced) — a user's explicit access state. */
  setAccess(profile_id: string, access: 'unrestricted' | 'restricted'): Promise<void>;
  /** global06: admin only — the company's enforcement switch (default off). */
  setEnforcement(company_id: string, enabled: boolean): Promise<void>;
}

// ── Global v1 Phase 7 — wizard drafts (global04) ───────────────────────────
export type SetupDraftKind = 'onboarding' | 'configuration';
/** One per user and kind; visible only to that user. Wizard input only, never business data. */
export interface SetupDraftRow {
  user_id: string;
  kind: SetupDraftKind;
  company_id: string | null;
  step: string;
  payload: Record<string, unknown>;
  updated_at: string;
}
export interface SetupDraftsAPI {
  /** The signed-in user's draft of this kind, or null (also on a database without global04). */
  get(kind: SetupDraftKind): Promise<SetupDraftRow | null>;
  save(kind: SetupDraftKind, step: string, payload: Record<string, unknown>, company_id?: string | null): Promise<void>;
  remove(kind: SetupDraftKind): Promise<void>;
}

export interface DataAdapter {
  auth: AuthAPI;
  companies: CompaniesAPI;
  printTemplates: PrintTemplatesAPI;
  documentPayments: DocumentPaymentsAPI;
  profiles: ProfilesAPI;
  users: UsersAPI;
  apiKeys: ApiKeysAPI;
  onboarding: OnboardingAPI;
  // Phase 2
  categories: CategoriesAPI;
  projects: ProjectsAPI;          // phase104 — projects / jobs
  productUnits: ProductUnitsAPI; // phase155 — packs
  inventorySettings: InventorySettingsAPI; // phase153 — optional inventory features
  companyConfiguration: CompanyConfigurationAPI; // Global v1 — activities + enabled modules
  branches: BranchesAPI;         // Global v1 Phase 6 — branches, warehouse links, user assignments
  setupDrafts: SetupDraftsAPI;   // Global v1 Phase 7 — wizard save and resume
  brands: BrandsAPI;
  warehouses: WarehousesManagementAPI;
  units: UnitsManagementAPI;
  vehicleMakes: VehicleMakesAPI;
  products: ProductsAPI;
  contacts: ContactsAPI;
  geography: GeographyAPI;
  exchangeRates: ExchangeRatesAPI;
  priceLevels: PriceLevelsAPI;
  // Phase 3
  coa: CoaAPI;
  accounting: AccountingAPI;
  stockLedger: StockLedgerAPI;
  // Phase 4
  invoices: InvoicesAPI;
  eInvoices: EInvoicesAPI;   // AC-4C — e-invoice document register
  eInvoiceProviders: EInvoiceProvidersAPI;   // phase174 — e-invoicing service provider
  ewayBills: EwayBillsAPI;                   // phase202 — India e-way bill
  zatca: ZatcaAPI;                           // phase195 — ZATCA (Saudi) onboarding
  eInvoiceInbox: EInvoiceInboxAPI;           // phase175 — received supplier e-invoices
  eInvoiceCompliance: EInvoiceComplianceAPI; // phase176 — Settings → E-invoicing overview
  fixedAssets: FixedAssetsAPI;   // AC-5A — fixed assets + depreciation
  amortization: AmortizationAPI; // AC-6A — prepaid / deferred / accrual schedules
  tds: TdsAPI;                   // AC-7A — India TDS (withholding)
  salesQuotes: SalesQuotesAPI;
  salesOrders: SalesOrdersAPI;           // phase219
  deliveryNotes: DeliveryNotesAPI;       // phase219
  payments: PaymentsAPI;
  credits: CreditsAPI;                   // phase227 — apply credit to many documents
  backup: BackupAPI;
  bankAccounts: BankAccountsAPI;
  taxRates: TaxRatesAPI;
  reports: ReportsAPI;
  // Phase 5
  purchaseOrders: PurchaseOrdersAPI;
  goodsReceipts: GoodsReceiptsAPI;
  vendorBills: VendorBillsAPI;
  vendorPayments: VendorPaymentsAPI;
  // Phase 6
  stockTransfers: StockTransfersAPI;
  stockRepacks: StockRepacksAPI;         // phase157
  inventoryAdjustments: InventoryAdjustmentsAPI;
  productSerials: ProductSerialsAPI;
  // Phase 7
  pos: PosAPI;
  // Phase 8
  bankTransfers: BankTransfersAPI;
  expenses: ExpensesAPI;
  pdcCheques: PDCChequesAPI;
  // Phase 9
  creditNotes: CreditNotesAPI;
  salesReturns: SalesReturnsAPI;
  purchaseReturns: PurchaseReturnsAPI;
  debitNotes: DebitNotesAPI;
  // Phase 10
  systemHealth: SystemHealthAPI;
  // Phase 12.12: Bank Reconciliation
  bankReconciliations: BankReconciliationsAPI;
  // Phase 12.13: Admin / destructive operations
  admin: AdminAPI;
  // Phase 12.16: Salespeople master data
  salespeople: SalespeopleAPI;
  // Phase 14.09: Opening Balances wizard
  openingBalances: OpeningBalancesAPI;
  // Payroll P1 (owner override 2026-06-13)
  employees: EmployeesAPI;
  leave: LeaveAPI;               // phase165/166 — HRMS H2 leave engine
  staff: StaffAPI;
  team: TeamAPI;
  approvals: ApprovalsAPI;
  support: SupportAPI;
  legal: LegalAPI;
  payroll: PayrollAPI;
  // Document numbering settings (2026-06-13)
  documentSequences: DocumentSequencesAPI;
  // Phase 31 — SaaS subscription & billing (M1/M2)
  billing: BillingAPI;
  // Header search (Ctrl+K), 2026-12-03
  globalSearch: GlobalSearchAPI;
}

// ── Header search (Ctrl+K), 2026-12-03 ─────────────────────────────────────
/** What a document hit opens. Matches the DocType names in lib/doc-links. */
export type GlobalSearchKind =
  | 'invoice' | 'quote' | 'sales_order' | 'delivery_note' | 'customer_payment' | 'credit_note'
  | 'vendor_bill' | 'vendor_payment' | 'purchase_order' | 'goods_receipt' | 'expense' | 'debit_note'
  | 'employee';

export interface GlobalSearchHit {
  kind:     GlobalSearchKind;
  id:       string;
  /** Document number, or the employee's name. */
  title:    string;
  /** Customer / supplier name, or the employee's code. */
  party:    string | null;
  date:     string | null;
  amount:   number | null;
  /** Null when the table keeps no currency (expenses, receipts): base currency. */
  currency: string | null;
  status:   string | null;
}

export interface GlobalSearchAPI {
  /**
   * Documents and employees matching `query`, searched in the database (RLS
   * scoped), newest first, at most `per_kind` hits per kind. Only `kinds` are
   * searched: the caller passes the ones the user's role may read. Document
   * numbers match loosely, so "inv12" finds "INV-0012".
   */
  documents(company_id: string, query: string, kinds: GlobalSearchKind[], per_kind?: number): Promise<GlobalSearchHit[]>;
}

// ── Phase 31 — SaaS subscription & billing ──────────────────────────────────
// New tables aren't in the generated DB types yet; these are hand-written views.
export interface SubscriptionPlanView {
  code: string;
  name: string;
  monthly_price: number;
  /** Phase 35 — 6-month price (0 until the M3 migration is applied). */
  half_yearly_price?: number;
  yearly_price: number;
  price_currency: string;
  trial_days: number;
  features: Record<string, unknown>;
}
export interface SubscriptionView {
  id: string;
  company_id: string;
  status: string;
  billing_cycle: string | null;
  provider: string;
  grandfathered: boolean;
  trial_start: string | null;
  trial_end: string | null;
  trial_days_left: number | null;
  current_period_start: string | null;
  current_period_end: string | null;
  next_billing_date: string | null;
  amount: number | null;
  currency: string | null;
  cancel_at_period_end: boolean;
  plan: SubscriptionPlanView | null;
}
export interface BillingAddressRow {
  company_id: string;
  company_name: string | null;
  address: string | null;
  country: string | null;
  state: string | null;
  city: string | null;
  postal_code: string | null;
  tax_number: string | null;
  phone: string | null;
  email: string | null;
}
/** Phase 35 — one PayPal payment result (IDs only, never card data). */
export interface SubscriptionPaymentRow {
  id: string;
  provider: string;
  provider_payment_id: string | null;
  amount: number;
  currency: string;
  status: string;
  paid_at: string | null;
  created_at: string;
}

export interface BillingAPI {
  /** The caller's own subscription (+ plan), via get_my_subscription(). Null if none. */
  getSubscription(): Promise<SubscriptionView | null>;
  getAddress(company_id: string): Promise<BillingAddressRow | null>;
  upsertAddress(company_id: string, data: Partial<BillingAddressRow>): Promise<void>;
  /** Phase 35 — payment history (empty until the M3 migration is applied). */
  listPayments(company_id: string): Promise<SubscriptionPaymentRow[]>;
  /** phase139 — the provider customers pay with ('razorpay' | 'paypal'), or null when none is switched on. */
  getActiveProvider(): Promise<string | null>;
  /** phase151 — the caller's company access (full / grace / read_only). Null if unknown. */
  getAccess(): Promise<CompanyAccess | null>;
}

/** phase151 — company_access(): derived from the subscription and today's date. */
export interface CompanyAccess {
  state: 'full' | 'grace' | 'read_only';
  reason: 'no_subscription' | 'exempt' | 'active' | 'free_period' | 'paid_period' | 'ended' | 'payment_failed';
  status: string | null;
  ends_on: string | null;
  read_only_from: string | null;
  days_left: number | null;
  auto_renews: boolean;
  warn: boolean;
  exempt: boolean;
  /** Whether read-only is actually applied (billing_settings.enforcement). */
  enforcement: boolean;
}

// ── Document numbering ──────────────────────────────────────────────────────
export type DocumentSequenceRow = Tables['document_sequences']['Row'];

export interface DocumentSequencesAPI {
  list(company_id: string): Promise<DocumentSequenceRow[]>;
  /**
   * Upsert one prefix's settings. `current_value` is the LAST issued
   * number — the next document gets current_value + 1.
   */
  save(company_id: string, prefix: string, patch: {
    format: string; pad_zeros: number; reset_yearly: boolean; current_value: number;
  }): Promise<void>;
}

// ── Payroll P1 — row types + APIs ───────────────────────────────────────────
// phase182 — social insurance schemes the employee belongs to (codes).
export type EmployeeRow       = Tables['employees']['Row'] & { social_schemes?: string[] };
export type EmployeeInsert    = Omit<Tables['employees']['Insert'], 'id' | 'created_at' | 'updated_at'>;
// phase182 — social insurance totals posted at confirm.
export type PayrollRunRow     = Tables['payroll_runs']['Row'] & { total_social_employee?: number; total_social_employer?: number };
export type PayrollRunInsert  = Omit<Tables['payroll_runs']['Insert'], 'id' | 'created_at' | 'updated_at'>;
// phase167 — branch kept on each line and how the builder made it (calc).
export type PayrollRunItemRow    = Tables['payroll_run_items']['Row'] & { branch_id?: string | null; calc?: PayrollLineCalc | null;
  /** phase182 — social insurance shares (worked out again at confirm). The employee share comes off net pay. */
  social_employee?: number; social_employer?: number } & OvertimeHours;
export type PayrollRunItemInsert = Omit<Tables['payroll_run_items']['Insert'], 'id' | 'created_at'> & { id?: string } & OvertimeHours;
/** phase184 — overtime hours by kind. When any is above 0 the database works
 *  out `overtime` from them at the company's rates (one calculation). */
export interface OvertimeHours { ot_hours_normal?: number; ot_hours_rest?: number; ot_hours_holiday?: number }
/** phase184 — overtime rates: hourly wage = wage ÷ days_per_month ÷ hours_per_day;
 *  rates are multipliers of it (1.25 = 125%). Country defaults in the database. */
export interface OvertimeParams {
  wage_basis: GratuityWageBasis; days_per_month: number; hours_per_day: number;
  rate_normal: number; rate_rest: number; rate_holiday: number;
}
export interface OvertimeRate { employee_id: string; hourly: number; rate_normal: number; rate_rest: number; rate_holiday: number }

/** phase167 — written by build_payroll_run on each line; read-only for the app. */
export interface PayrollLineCalc {
  basis: PayDayBasis; unpaid_base: UnpaidBase; paid_from: string; paid_to: string; full_month: boolean;
  daily_rate: number; unpaid_days: number; unpaid_amount: number;
  partly_paid_days: number; partly_paid_amount: number;
  leave: { type: string; request_id: string; days?: number; pay_pct?: number; banded?: boolean }[];
  component_earnings: number; component_deductions: number;
  /** phase179 (QC-1): leave salary already paid in advance for leave in these days. */
  leave_salary_days?: number; leave_salary_amount?: number;
}
/** phase179 — gratuity owed on a date by the company rule (one DB calculation). */
export interface GratuityDue {
  rule: GratuityRule; as_of: string; joining_date: string | null; service_days: number; unpaid_days: number;
  years: number; counted_years: number; min_years: number | null; eligible: boolean; basic: number; cap: number | null;
  amount: number; accrued: number; settled: number;
  /** phase180 — the wage the rule uses, the share paid for the reason for leaving,
   *  and the provision still set aside for the employee (accrued − settled). */
  wage: number; wage_basis: GratuityWageBasis | null; leaving_reason: LeavingReason | null; share: number;
  provision: number; params: GratuityParams | null;
}
/** phase180 — a gratuity rule's figures (country defaults, editable per company). */
export type GratuityWageBasis = 'basic' | 'basic_housing' | 'gross';
export interface GratuityParams {
  days_first: number; first_years: number; days_after: number; month_days: number;
  min_years: number; contract_min_years: number | null; cap_months: number | null; cap_amount: number | null;
  wage_basis: GratuityWageBasis; exclude_unpaid: boolean; part_year: 'prorata' | 'over_half';
  resignation: { under: number; share: number }[] | null;
  /** phase192 — service up to old_until (YYYY-MM-DD) counts at the old rates (Oman before the 2023 law, Bahrain before SIO). */
  old_until?: string | null; old_days_first?: number | null; old_first_years?: number | null; old_days_after?: number | null;
  /** phase192 — employees in these social-insurance schemes get no gratuity (Omanis in SPF, Bahrainis in SIO). */
  skip_schemes?: string[] | null;
  /** phase193 — India (Code on Social Security 2020): the wage is at least this share of total pay (0.5). */
  min_wage_share?: number | null;
}
export type LeavingReason = 'resignation' | 'termination' | 'contract_end' | 'retirement' | 'death' | 'other';
export const LEAVING_REASONS: LeavingReason[] = ['termination', 'resignation', 'contract_end', 'retirement', 'death', 'other'];
export interface GratuityEstimate { employee_id: string; amount: number; eligible: boolean; years: number }
/** phase183 (H6) — an employee leaving: notice → last working day → settlement. */
export type ExitStatus = 'open' | 'settled' | 'cancelled';
/** phase223 — what still needs attention on an exit; block = must be fixed before settling. */
export interface ExitWarning {
  code: 'run_missing' | 'run_draft' | 'no_joining_date' | 'loan_owed' | 'assets_out' | 'asset_charge' | 'leave_pending' | 'leave_overdrawn'
    | 'leave_unpaid' | 'clearance_pending' | 'documents_pending' | 'pay_late';
  block?: boolean; count?: number; amount?: number; deducted?: number; names?: string; date?: string;
}
export interface ExitItem { group: 'clearance' | 'documents'; key: string; state: 'pending' | 'done' | 'not_needed'; at: string | null; note: string | null; by_name: string | null }
/** The EOS & clearance tab apart from the money (that is ExitSheet). */
export interface ExitWorkspace { items: ExitItem[]; leave_days: number; unpaid_days: number; pay_by: string | null; warnings: ExitWarning[] }
export const ASSET_KINDS = ['laptop', 'phone', 'sim', 'vehicle', 'keys', 'access_card', 'tools', 'uniform', 'other'] as const;
export type AssetKind = typeof ASSET_KINDS[number];
export type AssetStatus = 'issued' | 'returned' | 'damaged' | 'lost' | 'handed_over';
/** phase223 — company property held by an employee. */
export interface EmployeeAssetRow {
  id: string; employee_id: string; fixed_asset_id: string | null; kind: AssetKind; name: string; serial_no: string | null; issued_on: string;
  note: string | null; status: AssetStatus; closed_on: string | null; close_note: string | null; charge_amount: number; from_asset_id: string | null;
}
export interface SaveEmployeeAsset {
  id: string | null; employee_id: string; kind: AssetKind; name: string; serial_no: string | null; issued_on: string; note: string | null; fixed_asset_id: string | null;
}
export interface ExitSettlement {
  date: string; bank_account_id: string; leave_salary_id: string | null; leave_days: number; leave_amount: number;
  gratuity: number; gratuity_je: string | null; loan_offset: number; loan_left: number;
  login: 'none' | 'removed' | 'kept_self' | 'kept_last_admin';
  /** phase223 — the warnings accepted when settling. */
  warnings?: ExitWarning[];
}
export interface EmployeeExit {
  id: string; employee_id: string; exit_type: LeavingReason; notice_date: string; last_working_day: string;
  status: ExitStatus; checklist: Record<string, { at: string; by: string }>; notes: string | null;
  cancel_reason: string | null; settlement: ExitSettlement | null; settled_at: string | null; created_at: string;
}
export interface ExitFinalRun {
  id: string; run_number: string; status: string; period_year: number; period_month: number;
  included: boolean; paid_to: string | null; net: number | null; loan_repayment: number | null;
}
/** What is owed at exit, from the existing calculations (leave engine, gratuity rule, loans). */
export interface ExitSheet {
  exit: EmployeeExit; employee_name: string; include_in_payroll: boolean; user_id: string | null;
  final_run: ExitFinalRun | null; leave_days: number; daily_rate: number; leave_amount: number;
  gratuity: GratuityDue | null; loan_owed: number; loan_from_gratuity: number;
}
export interface ExitFields { exit_type: LeavingReason; notice_date: string; last_working_day: string; notes?: string | null }
export interface SettleExitArgs {
  exit_id: string; bank_account_id: string; date: string; leave_days: number; leave_amount: number; gratuity: number;
  reason?: string | null; release?: boolean;
  /** phase223 — how much of the loan to take off. Calling this means the warnings were read and accepted. */
  loan_deduct: number;
}
export type PayDayBasis = 'thirty' | 'calendar' | 'working';
export type UnpaidBase = 'gross' | 'basic';
export type GratuityRule = 'uae' | 'india' | 'saudi' | 'qatar' | 'kuwait' | 'oman' | 'bahrain' | 'none';
export interface PayrollLineComponent {
  id: string; run_item_id: string; component_id: string | null; code: string; name: string;
  kind: 'earning' | 'deduction'; amount: number;
}
export interface SalaryComponent {
  id: string; company_id: string; code: string; name: string; name_ar: string | null;
  kind: 'earning' | 'deduction'; calc: 'fixed' | 'percent_basic'; prorate: boolean; is_active: boolean; sort_order: number;
}
export interface PayrollBuildResult { run_id: string; employees: number; basis: PayDayBasis; unpaid_base: UnpaidBase }
/** phase167 — one salary from a date (raises are new rows). */
export interface EmployeeSalaryRow {
  id: string; employee_id: string; effective_from: string;
  basic_salary: number; housing_allowance: number; transport_allowance: number; other_allowance: number;
  components: { component_id: string; amount: number }[]; note: string | null; created_at: string;
}
export interface SetSalaryArgs {
  employee_id: string; from: string; basic: number; housing: number; transport: number; other: number;
  components: { component_id: string; amount: number }[]; note?: string | null;
}
/** phase168 — Doc 3 P5. The amount owed is derived (loanBalance), never stored. */
export interface EmployeeLoanRow {
  id: string; company_id: string; employee_id: string; date: string; amount: number; monthly_installment: number;
  status: 'active' | 'settled' | 'written_off' | 'void'; kind: 'loan' | 'advance'; bank_account_id: string | null;
  journal_entry_id: string | null; notes: string | null; created_at: string;
}
export interface GiveLoanArgs {
  employee_id: string; amount: number; installment: number; date: string; bank_account_id: string;
  kind: 'loan' | 'advance'; note?: string | null;
}

export interface PayrollConfirmResult {
  run_id: string; je_id: string; entry_number: string;
  total_gross: number; total_net: number;
}
export interface PayrollPayResult {
  run_id: string; je_id: string; entry_number: string;
}

// Payroll P3a — gratuity settlement + leave salary
export type LeaveSalaryRow    = Tables['leave_salary_payments']['Row'];
export type LeaveSalaryInsert = Omit<Tables['leave_salary_payments']['Insert'], 'id' | 'created_at' | 'updated_at'>;

// phase163 — scanned employee documents (private bucket, payroll rights)
export type EmployeeDocType = 'emirates_id' | 'passport' | 'visa' | 'labour_card' | 'contract' | 'other' | 'medical' | 'leave';
export type EmployeeDocumentRow = Tables['employee_documents']['Row'];
/** Files accepted for employee photos and documents (the bucket enforces the same). */
export const EMPLOYEE_FILE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'application/pdf'] as const;
export const EMPLOYEE_FILE_MAX_BYTES = 5 * 1024 * 1024;

export interface EmployeesAPI {
  list(company_id: string, opts?: { includeInactive?: boolean }): Promise<EmployeeRow[]>;
  /** phase163 — one employee (null when not found or not visible). */
  get(id: string): Promise<EmployeeRow | null>;
  create(row: EmployeeInsert): Promise<EmployeeRow>;
  update(id: string, row: Partial<EmployeeInsert>): Promise<void>;
  getNextCode(company_id: string): Promise<string>;
  /** phase163 — replace the photo; returns the new storage path (already saved on the employee). */
  uploadPhoto(company_id: string, employee_id: string, file: File): Promise<string>;
  /** phase163 — remove the photo from the employee (and its file). */
  removePhoto(employee_id: string, photo_path: string): Promise<void>;
  listDocuments(employee_id: string): Promise<EmployeeDocumentRow[]>;
  /** phase166 — with leave_request_id the file supports that leave request (the employee may attach to their own). */
  uploadDocument(company_id: string, employee_id: string, doc_type: EmployeeDocType, file: File, leave_request_id?: string): Promise<void>;
  removeDocument(doc: EmployeeDocumentRow): Promise<void>;
  /** Short-lived link (5 minutes) to a photo or document. */
  fileUrl(storage_path: string): Promise<string>;
  /** Profile: this employee's payroll lines with their run (newest first). Read-only. */
  payrollHistory(employee_id: string): Promise<EmployeePayLine[]>;
  /** phase164 — employment history (newest first). Written only by the database. */
  history(employee_id: string): Promise<EmployeeEventRow[]>;
  /** phase169 — HR without payroll: employees with every pay and bank field empty. */
  listHr(includeInactive?: boolean): Promise<EmployeeRow[]>;
  getHr(id: string): Promise<EmployeeRow | null>;
  /** phase169 — HR save: only non-pay fields are written (the database ignores the rest). Returns the id. */
  hrSave(id: string | null, fields: Record<string, unknown>): Promise<string>;
  /** phase164 — validated, all-or-nothing import. */
  importRows(rows: Record<string, string>[]): Promise<EmployeeImportResult>;
}
export type EmployeeEventRow = Tables['employee_events']['Row'];
export interface EmployeeImportResult {
  ok: boolean; imported: number;
  errors: { row: number; field: string; message: string }[];
}
/** One payroll line of an employee, with its run. */
export interface EmployeePayLine {
  id: string; run_id: string; run_number: string; period_year: number; period_month: number;
  run_status: string; date: string;
  basic_salary: number; housing_allowance: number; transport_allowance: number; other_allowance: number;
  overtime: number; bonus: number; deductions: number; loan_repayment: number;
  /** phase182 — employee share of social insurance (comes off net pay). */
  social_employee: number;
}

// ── phase182 — social insurance (Doc 3 P1 / P6 / P7) ────────────────────────
export type SocialWageBase = 'basic' | 'basic_housing' | 'gross';
export interface SocialScheme {
  id: string; company_id: string; code: string; name: string; name_ar: string | null; country_code: string | null;
  employee_pct: number; employer_pct: number; employer_pct_after: number | null; after_years: number | null;
  wage_base: SocialWageBase; wage_cap: number | null; max_wage: number | null;
  is_active: boolean; needs_verification: boolean; source_note: string | null; sort_order: number;
}
export interface SocialContribution {
  id: string; run_id: string; run_item_id: string; employee_id: string; scheme_code: string; scheme_name: string;
  wage: number; employee_pct: number; employer_pct: number; employee_amount: number; employer_amount: number;
}
/** What each fund is owed: contributions of confirmed runs − posted payments (derived). */
export interface SocialOwed { scheme_code: string; scheme_name: string; employee_share: number; employer_share: number; paid: number; owed: number }
export interface SocialPayment {
  id: string; number: string; scheme_code: string; date: string; amount: number; bank_account_id: string;
  reference: string | null; status: 'posted' | 'void'; journal_entry_id: string | null; void_reason: string | null; created_at: string;
}
export interface PaySocialArgs { scheme_code: string; amount: number; bank_account_id: string; date: string; reference?: string | null }

// ── phase129 — one staff identity (employees) shared by Sales / Purchasing / Payroll
export type StaffRole = 'sales' | 'purchasing';
/** What a non-payroll user may see of a person: no salary, no bank data. */
export interface StaffSearchRow {
  employee_id: string; code: string | null; name: string; is_active: boolean;
  has_sales: boolean; is_purchaser: boolean; salesperson_id: string | null;
}
export interface StaffListRow {
  employee_id: string; code: string | null; name: string; name_ar: string | null; is_active: boolean;
}
export interface StaffCreateInput {
  name: string; name_ar?: string | null; phone?: string | null; email?: string | null;
  role: StaffRole; commission_pct?: number;
}
export interface StaffCreateResult { employee_id: string; salesperson_id: string | null; code: string }
export interface StaffAPI {
  /** Find existing people before creating one (id / code / name / roles only). */
  search(query: string): Promise<StaffSearchRow[]>;
  /** Selector source for a role. */
  list(role: StaffRole, includeInactive?: boolean): Promise<StaffListRow[]>;
  /** Quick create from Sales / Purchasing: basic identity + the role. Posts nothing. */
  create(input: StaffCreateInput): Promise<StaffCreateResult>;
  /** Give (on=true) or take away (on=false, payroll only) a role. */
  assignRole(employee_id: string, role: StaffRole, on: boolean, commission_pct?: number | null): Promise<{ salesperson_id: string | null }>;
  /** Name / contact (and commission for a salesperson). */
  updateBasic(employee_id: string, input: { name: string; name_ar?: string | null; phone?: string | null; email?: string | null; commission_pct?: number | null }): Promise<void>;
  /** Only an employee with no payroll or document history. */
  deleteEmployee(employee_id: string): Promise<void>;
}

// ── phase144 — Team: who reports to whom, and which login each employee uses
/** Org-chart view of a person: never salary, bank or ID data. */
export interface TeamMember {
  employee_id: string; code: string | null; name: string; name_ar: string | null;
  designation: string | null; department: string | null;
  /** The manager; null only for the company's top person. */
  reports_to_id: string | null;
  is_active: boolean; has_sales: boolean; is_purchaser: boolean;
  /** Login details — only returned to admins (users.manage); null for everyone else. */
  user_id: string | null; user_name: string | null; user_email: string | null;
}
export interface TeamAPI {
  /** Everyone in the company (the top person is always included). */
  list(includeInactive?: boolean): Promise<TeamMember[]>;
  /** Preview of the code the next new employee gets. */
  nextCode(): Promise<string>;
  /** Admin: change who an employee reports to (loops are refused). */
  setManager(employee_id: string, manager_id: string): Promise<void>;
  /** Admin: make this employee the top person; the old top reports to them. */
  setTop(employee_id: string): Promise<void>;
  /** Admin: job title and department. */
  updatePosition(employee_id: string, designation: string | null, department: string | null): Promise<void>;
  /** Admin: the login this employee signs in with (null to unlink). */
  linkUser(employee_id: string, user_id: string | null): Promise<void>;
}

// ── phase145 — Approvals (batch 1: purchasing documents)
export type ApprovalDocType =
  | 'purchase_order' | 'goods_receipt' | 'vendor_bill' | 'debit_note' | 'expense'
  | 'vendor_payment' | 'vendor_refund' | 'vendor_credit_refund'
  // phase146 — sales
  | 'sales_quote' | 'invoice' | 'credit_note' | 'customer_receipt' | 'customer_refund' | 'customer_credit_refund'
  // phase147 — inventory, accounting, banking, payroll
  | 'inventory_adjustment' | 'bank_transfer' | 'fixed_asset_purchase' | 'payroll_run'
  // phase149
  | 'stock_transfer'
  // phase150 — manual journals wait in their request and post on approval
  | 'journal_entry';
export interface ApprovalRule { doc_type: ApprovalDocType; enabled: boolean; min_amount: number }
/** Why someone can't approve: inactive | no_login | login_disabled | no_authority | no_permission. */
export type ApproverProblem = string | null;
export interface ApprovalAuthority {
  id: string; employee_id: string; code: string | null; name: string; designation: string | null;
  doc_type: ApprovalDocType | '*'; max_amount: number | null; problem: ApproverProblem;
}
export interface ApprovalConfig { rules: ApprovalRule[]; authorities: ApprovalAuthority[] }
export interface ApproverRow {
  employee_id: string; code: string | null; name: string; designation: string | null;
  max_amount: number | null; problem: ApproverProblem; is_default: boolean;
}
export interface DocApprovalRequest {
  id: string; status: 'pending' | 'approved' | 'rejected' | 'cancelled'; amount_base: number;
  assignee_employee_id: string | null; assignee: string | null; submitted_by: string | null;
  submitted_by_me: boolean; can_act: boolean; assigned_to_me: boolean;
  decided_by: string | null; decided_at: string | null; created_at: string; reason: string | null;
}
export interface DocApprovalState {
  rule_enabled: boolean; min_amount: number; is_admin: boolean; my_employee_id: string | null;
  /** phase149 — for a saved document: its amount as the server values it, and
   *  whether that needs approval (null before phase149 / for unsaved). */
  amount_base?: number | null; needs?: boolean | null;
  request: DocApprovalRequest | null;
}
export interface ApprovalStepRow {
  action: 'submitted' | 'passed_on' | 'approved' | 'override' | 'forwarded' | 'rejected' | 'cancelled' | 'admin_reopen' | 'admin_void';
  created_at: string; by_user: string | null; by_name: string | null; to_name: string | null;
  note: string | null; amount_base: number | null;
}
export interface ApprovalRequestRow {
  id: string; doc_type: ApprovalDocType; doc_id: string; doc_number: string | null;
  amount_base: number; currency: string | null; amount_doc: number | null;
  status: DocApprovalRequest['status']; submitted_by: string | null; assignee: string | null;
  assignee_employee_id: string | null; created_at: string; decided_at: string | null;
  note: string | null; can_act: boolean;
}
/** phase150 — a manual journal sent for approval (it posts only when approved). */
export interface PendingJournal {
  doc_id: string;
  status: DocApprovalRequest['status'];
  amount_base: number;
  data: { description?: string; currency?: string; lines: { account_code: string; debit: number; credit: number; description?: string; contact_id?: string }[] };
  dates: string[];
  reverse_je_id: string | null;
  reverse_entry_number: string | null;
  posted: { id: string; entry_number: string; date: string }[];
  accounts: Record<string, string>;
  contacts: Record<string, string>;
  submitted_by_me: boolean;
}
export interface ApprovalsAPI {
  /** Rules for everyone; authorities only for admins. */
  config(): Promise<ApprovalConfig>;
  saveRule(doc_type: ApprovalDocType, enabled: boolean, min_amount: number): Promise<void>;
  setAuthority(employee_id: string, doc_type: ApprovalDocType | '*', max_amount: number | null): Promise<void>;
  removeAuthority(id: string): Promise<void>;
  /** People who may approve this document type (the default first). */
  listApprovers(doc_type: ApprovalDocType): Promise<ApproverRow[]>;
  submit(doc_type: ApprovalDocType, doc_id: string, assignee: string, note?: string | null,
         confirm_args?: Record<string, unknown>): Promise<string>;
  /** Final approval confirms the document; above the approver's limit it passes on. */
  approve(request_id: string, next_employee_id?: string | null, note?: string | null): Promise<{ status: 'approved' | 'pending'; next_employee_id?: string }>;
  reject(request_id: string, reason: string): Promise<void>;
  forward(request_id: string, to_employee_id: string, note?: string | null): Promise<void>;
  cancel(request_id: string): Promise<void>;
  docState(doc_type: ApprovalDocType, doc_id: string | null): Promise<DocApprovalState>;
  docSteps(doc_id: string): Promise<ApprovalStepRow[]>;
  list(scope: 'waiting' | 'mine' | 'history', all?: boolean): Promise<ApprovalRequestRow[]>;
  /** phase150 — a journal waiting for approval (or decided), for its review page. */
  pendingJournal(doc_id: string): Promise<PendingJournal | null>;
}

export interface PayrollAPI {
  listRuns(company_id: string): Promise<PayrollRunRow[]>;
  getRun(id: string): Promise<PayrollRunRow | null>;
  getItems(run_id: string): Promise<PayrollRunItemRow[]>;
  /** Insert run header + items. Caller pre-fills items from active employees. */
  createRun(run: PayrollRunInsert, items: PayrollRunItemInsert[]): Promise<PayrollRunRow>;
  /** Replace items + notes on a DRAFT run. */
  updateRun(id: string, items: PayrollRunItemInsert[], notes?: string | null): Promise<void>;
  /** Hard-delete a DRAFT run (items cascade). */
  removeRun(id: string): Promise<void>;
  /** Posts the accrual JE: Dr 6100 / Cr 1450 (loans) / Cr 2350 (net). */
  confirmRun(run_id: string): Promise<PayrollConfirmResult>;
  /** Posts the payment JE: Dr 2350 / Cr bank. */
  payRun(run_id: string, bank_account_id: string, date?: string): Promise<PayrollPayResult>;
  /** phase131 — reverse a confirmed/paid run at its own voucher dates. */
  voidRun(run_id: string, reason: string): Promise<void>;
  getNextRunNumber(company_id: string): Promise<string>;
  /** phase167 — rebuild a DRAFT run's lines (salary history, part months, leave, components). */
  buildRun(run_id: string): Promise<PayrollBuildResult>;
  /** phase167 — component lines of a run (for the breakdown and the payslip). */
  lineComponents(run_id: string): Promise<PayrollLineComponent[]>;
  /** phase184 — hourly wage and overtime rates per line of a run (for showing the amount as hours are typed). */
  overtimeRates(run_id: string): Promise<OvertimeRate[]>;
  /** phase184 — the country's standard overtime figures for the user's company. */
  overtimeDefaults(): Promise<OvertimeParams | null>;
  listComponents(): Promise<SalaryComponent[]>;
  saveComponent(row: Partial<SalaryComponent> & { company_id: string }): Promise<void>;
  /** phase167 — salary history, newest first; setSalary records one from a date. */
  salaryHistory(employee_id: string): Promise<EmployeeSalaryRow[]>;
  setSalary(a: SetSalaryArgs): Promise<string>;
  /** phase168 — loans and salary advances. */
  listLoans(employee_id?: string): Promise<EmployeeLoanRow[]>;
  loanBalance(employee_id: string): Promise<number>;
  giveLoan(a: GiveLoanArgs): Promise<{ loan_id: string; je_id: string; entry_number: string }>;
  voidLoan(loan_id: string, reason: string): Promise<void>;
  setLoanInstallment(loan_id: string, installment: number): Promise<void>;

  // ── phase182: social insurance ──
  listSocialSchemes(): Promise<SocialScheme[]>;
  saveSocialScheme(row: Partial<SocialScheme> & { company_id: string }): Promise<void>;
  /** Adds the company's country schemes, switched off and marked "check before use". */
  installSocialSchemes(): Promise<{ added: number; country: string }>;
  socialContributions(run_id: string): Promise<SocialContribution[]>;
  socialOwed(): Promise<SocialOwed[]>;
  listSocialPayments(): Promise<SocialPayment[]>;
  /** Dr 2370 / Cr bank (Doc 3 P7), up to what the fund is owed. */
  paySocialInsurance(a: PaySocialArgs): Promise<{ id: string; number: string; je_id: string; entry_number: string }>;
  voidSocialPayment(id: string, reason: string): Promise<void>;

  // ── phase183 (H6): exit workflow ──
  /** The employee's live exit (open or settled), or null. */
  getExit(employee_id: string): Promise<EmployeeExit | null>;
  /** Every employee's live exit (open or settled), newest first. */
  listExits(): Promise<EmployeeExit[]>;
  startExit(employee_id: string, f: ExitFields): Promise<string>;
  updateExit(exit_id: string, f: ExitFields): Promise<void>;
  /** phase223 — sign-offs, leaving documents, warnings and company property. */
  exitWorkspace(exit_id: string): Promise<ExitWorkspace>;
  setExitItem(exit_id: string, key: string, state: ExitItem['state'], note: string | null): Promise<void>;
  listEmployeeAssets(employee_id: string): Promise<EmployeeAssetRow[]>;
  saveEmployeeAsset(a: SaveEmployeeAsset): Promise<void>;
  setEmployeeAssetStatus(a: { id: string; status: AssetStatus; date?: string; note?: string | null; charge?: number; to_employee_id?: string | null }): Promise<void>;
  deleteEmployeeAsset(id: string): Promise<void>;
  cancelExit(exit_id: string, reason: string): Promise<void>;
  exitSheet(exit_id: string): Promise<ExitSheet>;
  /** Leave salary + gratuity (loan taken off first), employee inactive, login off. */
  settleExit(a: SettleExitArgs): Promise<ExitSettlement>;

  // ── P3a: gratuity settlement ──
  /** End-of-service payout: Dr 2360 / Cr bank, optionally deactivate. */
  /** phase171 (LOAN-01): refused while a loan is owed unless loan_ack is true. */
  settleGratuity(employee_id: string, amount: number, bank_account_id: string, opts?: { date?: string; deactivate?: boolean; loan_ack?: boolean; reason?: string | null;
    /** phase180 — kept on the employee; changes the amount due (e.g. Saudi resignation). */
    leaving_reason?: LeavingReason | null;
    /** phase180 (Doc 3 P4) — release provision − amount to 6100 so the provision ends at zero. */
    release?: boolean }): Promise<{ je_id: string; entry_number: string }>;
  /** phase179 — gratuity owed on a date (company rule, minimum service, unpaid leave excluded). */
  gratuityDue(employee_id: string, as_of: string, leaving_reason?: LeavingReason | null): Promise<GratuityDue>;
  /** phase180 — a rule's standard figures (no rule = the company's). */
  gratuityRuleDefaults(rule?: GratuityRule | null): Promise<GratuityParams | null>;
  /** phase179 — every active employee's gratuity owed on a date. */
  gratuityEstimates(as_of?: string): Promise<GratuityEstimate[]>;
  /** phase179 — the daily rate payroll uses (prices leave salary paid in advance). */
  dailyRate(employee_id: string, on: string): Promise<number>;

  // ── P3a: leave salary (standalone) ──
  listLeaveSalary(company_id: string): Promise<LeaveSalaryRow[]>;
  createLeaveSalary(row: LeaveSalaryInsert): Promise<LeaveSalaryRow>;
  /** Posts Dr 6100 / Cr bank and marks the record paid. */
  payLeaveSalary(id: string): Promise<{ je_id: string; entry_number: string }>;
  /** phase171 (LS-02): reverses the payment at its date and gives the days back. */
  voidLeaveSalary(id: string, reason: string): Promise<void>;
  removeLeaveSalary(id: string): Promise<void>;
}

// ── phase135 — Terms / Privacy agreement ───────────────────────────────────
export type LegalDocType = 'terms' | 'privacy';
export interface LegalDocumentStatus {
  doc_type: LegalDocType; version: string; sha256: string; effective_at: string;
  requires_acceptance: boolean; change_summary_en: string | null; change_summary_ar: string | null;
  accepted: boolean; declined: boolean;
}
export interface LegalStatus { enforcement: boolean; documents: LegalDocumentStatus[]; all_accepted: boolean }
export interface LegalAPI {
  /** What the signed-in user still owes (server-computed). */
  status(): Promise<LegalStatus>;
  /** Record acceptance of exactly these versions/fingerprints, for the caller only. */
  accept(items: { doc_type: LegalDocType; version: string; sha256: string }[],
         opts: { onBehalfOfCompany: boolean; platform: 'web' | 'android' | 'unknown'; appVersion?: string | null }): Promise<LegalStatus>;
  decline(opts: { platform: 'web' | 'android' | 'unknown'; appVersion?: string | null }): Promise<LegalStatus>;
}

// ── phase133 — Help & Support Center ───────────────────────────────────────
export type SupportCategory = 'assistance' | 'bug' | 'feature' | 'feedback';
export type SupportStatus = 'submitted' | 'in_progress' | 'waiting_for_user' | 'resolved' | 'closed';
export type SupportPriority = 'low' | 'normal' | 'high' | 'urgent';
export interface SupportTicketRow {
  id: string; ticket_number: string; company_id: string; created_by: string;
  category: SupportCategory; subject: string; description: string; module: string | null;
  contact_preference: 'in_app' | 'email'; status: SupportStatus; priority: SupportPriority;
  assigned_to: string | null; last_user_message_at: string; last_operator_message_at: string | null;
  user_last_read_at: string; operator_last_read_at: string | null;
  created_at: string; updated_at: string; resolved_at: string | null; closed_at: string | null;
}
export interface SupportMessageRow {
  id: string; ticket_id: string; sender_id: string | null; sender_type: 'user' | 'operator';
  message: string; created_at: string;
}
export interface SupportAttachmentRow {
  id: string; ticket_id: string; message_id: string | null; storage_path: string;
  original_filename: string; mime_type: string; file_size: number; uploaded_by: string | null; created_at: string;
}
export interface SupportActivityRow {
  id: string; ticket_id: string; actor_id: string | null; actor_type: 'user' | 'operator';
  action: string; previous_value: string | null; new_value: string | null; created_at: string;
}
export interface SupportInboxRow {
  id: string; ticket_number: string; category: SupportCategory; subject: string; status: SupportStatus;
  priority: SupportPriority; assigned_to: string | null; company_name: string; requester_name: string | null;
  requester_email: string | null; created_at: string; updated_at: string; unread: boolean;
}
export interface SupportTicketContext {
  company_name: string; country_code: string; requester_name: string | null; requester_email: string | null;
  operators: { user_id: string; name: string }[];
}
export interface SupportCreateInput {
  category: SupportCategory; subject: string; description: string;
  module?: string | null; contact_preference?: 'in_app' | 'email'; client_request_id: string;
}
export interface SupportAPI {
  createTicket(input: SupportCreateInput): Promise<{ id: string; ticket_number: string; duplicate: boolean }>;
  listMyTickets(): Promise<SupportTicketRow[]>;
  getTicket(id: string): Promise<SupportTicketRow | null>;
  listMessages(ticket_id: string): Promise<SupportMessageRow[]>;
  listAttachments(ticket_id: string): Promise<SupportAttachmentRow[]>;
  listActivity(ticket_id: string): Promise<SupportActivityRow[]>;
  addMessage(ticket_id: string, message: string): Promise<{ id: string; status: SupportStatus }>;
  /** Upload to the private bucket, then register. File must already be checked (lib/support-files). */
  uploadAttachment(ticket_id: string, message_id: string | null, file: File, mime: string): Promise<void>;
  /** Short-lived signed URL; Storage refuses it unless the caller can access the ticket. */
  attachmentUrl(storage_path: string): Promise<string>;
  markRead(ticket_id: string): Promise<void>;
  unreadCounts(): Promise<{ mine: number; inbox: number; is_operator: boolean }>;
  userSetStatus(ticket_id: string, action: 'close' | 'reopen'): Promise<void>;
  // Operators only (the server refuses everyone else)
  inbox(filters: { status?: string; category?: string; priority?: string; search?: string; limit?: number; offset?: number }): Promise<SupportInboxRow[]>;
  operatorUpdate(ticket_id: string, patch: { status?: SupportStatus; priority?: SupportPriority; assign?: boolean; assigned_to?: string | null }): Promise<void>;
  ticketContext(ticket_id: string): Promise<SupportTicketContext>;
}

// ── Phase 14.09: Opening Balances ─────────────────────────────────────────
/** Direction of a migrated opening row.
 *  - ar_owed         → unpaid customer invoice carried over (we expect to collect)
 *  - ap_owed         → unpaid supplier bill carried over (we expect to pay)
 *  - customer_credit → customer overpaid us in the old system; sits as advance
 *  - vendor_credit   → we overpaid the supplier in the old system; sits as advance
 */
export type OpeningBalanceType =
  | 'ar_owed'
  | 'ap_owed'
  | 'customer_credit'
  | 'vendor_credit';

export interface OpeningBalanceInput {
  type:        OpeningBalanceType;
  contact_id:  string;
  /** OLD system's document number; becomes invoice/bill/payment number. */
  doc_number:  string;
  /** ORIGINAL document date — drives aging once posted. */
  date:        string;
  /** Original due date (only meaningful for ar_owed / ap_owed). */
  due_date?:   string | null;
  amount:      number;
  currency?:   string;
  notes?:      string | null;
}

export interface OpeningBalanceResult {
  type:             OpeningBalanceType;
  doc_id:           string;
  doc_number:       string;
  journal_entry_id: string;
  entry_number:     string;
}

export interface OpeningBalancesAPI {
  /** Posts one opening-balance row; called in a loop from the wizard so
   *  each row gets its own JE keyed to the original document date. */
  post(input: OpeningBalanceInput): Promise<OpeningBalanceResult>;
  /** Phase 14.09b — posts one direct-GL opening balance against any
   *  CoA account (Dr/Cr the account; opposite leg lands on 3010
   *  Opening Balance Equity). Used for fixed assets, long-term, capital,
   *  retained earnings, cash on hand. */
  postGl(input: GLOpeningBalanceInput): Promise<GLOpeningBalanceResult>;
  /** Phase 14.09c — posts an opening balance against a specific BANK
   *  ACCOUNT (resolves to the bank's coa_account_id, updates the bank's
   *  opening_balance + opening_balance_date columns, and tags the JE
   *  with source_type='opening_bank'). Preferred over postGl for cash /
   *  bank lines because it keeps the bank reconciliation report in
   *  sync. */
  postBank(input: BankOpeningBalanceInput): Promise<BankOpeningBalanceResult>;
  /** Lists every opening-balance document ever posted for this company,
   *  for the wizard's "Already posted" review panel. Union of subsidiary
   *  opening rows (14.09), direct-GL openings (14.09b), and bank
   *  openings (14.09c). Voided rows are excluded by default. */
  listPosted(company_id: string): Promise<OpeningBalanceListed[]>;
  /** Phase 14.09b — current balance on 3010. Should be zero after a
   *  complete migration; non-zero is an audit flag. */
  get3010Balance(company_id: string): Promise<number>;
  /** Phase 14.09c — voids one posted opening row. Reverses the underlying
   *  JE and marks the source doc void (if any). Reason is shown in the
   *  audit log + the reversal JE description. */
  void(doc_id: string, doc_type: VoidableDocType, reason?: string): Promise<void>;
  /** Phase 14.14n — atomically edits a posted opening row. Voids the
   *  original and posts a fresh row with new values, all inside a single
   *  Postgres transaction. If the new post fails, the void is rolled back
   *  so the original row stays intact (no half-edited state). */
  edit(input: EditOpeningBalanceInput): Promise<EditOpeningBalanceResult>;
  /** Phase 14.14p — returns the non-voided opening-bank JE for a specific
   *  bank account (by source_id), or null if none has been posted yet.
   *  Used by the bank-accounts edit form to correctly call edit() vs postBank(). */
  getBankOpeningJE(bank_account_id: string): Promise<{
    doc_id: string; doc_number: string; date: string; amount: number;
  } | null>;
}

// ── Phase 14.14n: atomic edit ─────────────────────────────────────────────
export type EditOpeningPayload =
  | {
      kind: 'subsidiary';
      type:        OpeningBalanceType;
      contact_id:  string;
      doc_number:  string;
      date:        string;
      due_date?:   string | null;
      amount:      number;
      currency?:   string;
      notes?:      string | null;
    }
  | {
      kind: 'gl';
      account_id: string;
      direction:  'debit' | 'credit';
      amount:     number;
      date:       string;
      notes?:     string | null;
    }
  | {
      kind: 'bank';
      bank_account_id: string;
      direction:       'debit' | 'credit';
      amount:          number;
      date:            string;
      notes?:          string | null;
    };

export interface EditOpeningBalanceInput {
  doc_id:        string;
  void_doc_type: VoidableDocType;
  payload:       EditOpeningPayload;
}

export type EditOpeningBalanceResult =
  | OpeningBalanceResult
  | GLOpeningBalanceResult
  | BankOpeningBalanceResult;

export type VoidableDocType = 'invoice' | 'vendor_bill' | 'payment' | 'opening_gl' | 'opening_bank';

// ── Phase 14.09b: GL opening balances ─────────────────────────────────────
export interface GLOpeningBalanceInput {
  account_id: string;
  direction:  'debit' | 'credit';
  amount:     number;
  date:       string;
  notes?:     string | null;
}

export interface GLOpeningBalanceResult {
  journal_entry_id: string;
  entry_number:     string;
  account_code:     string;
  account_name:     string;
  direction:        'debit' | 'credit';
  amount:           number;
}

// Phase 14.09c — bank-specific opening balance.
export interface BankOpeningBalanceInput {
  bank_account_id: string;
  direction:       'debit' | 'credit';
  amount:          number;
  date:            string;
  notes?:          string | null;
}
export interface BankOpeningBalanceResult {
  journal_entry_id: string;
  entry_number:     string;
  bank_account_id:  string;
  bank_name:        string;
  account_code:     string;
  direction:        'debit' | 'credit';
  amount:           number;
}

export interface OpeningBalanceListed {
  type:        OpeningBalanceType | 'gl_debit' | 'gl_credit' | 'bank_debit' | 'bank_credit';
  /** Identifier for void(): for subsidiary rows it's the invoice/bill/
   *  payment id; for GL + bank rows it's the JE id. */
  doc_id:      string;
  /** Type tag passed back to openingBalances.void(). Matches what the
   *  void RPC's p_doc_type expects. */
  void_doc_type?: VoidableDocType;
  doc_number:  string;
  /** For subsidiary rows: the customer/supplier. For GL rows: empty
   *  (no contact). */
  contact_id:  string;
  contact_name: string;
  /** For GL rows: the CoA account code (e.g. "1500"). For subsidiary
   *  rows: empty. */
  account_code?: string;
  /** For GL rows: the CoA account name. */
  account_name?: string;
  date:        string;
  due_date?:   string | null;
  amount:      number;
  currency:    string;
  outstanding: number;             // remaining open portion
  status:      string;             // 'confirmed' | 'void' | 'paid' ...
  posted_at:   string;
}

// ── Phase 12.13: Admin ────────────────────────────────────────────────────
export interface ResetCompanyDataResult {
  company_id: string;
  reset_at:   string;
  counts:     Record<string, number>;
}

export interface AdminAPI {
  /**
   * DESTRUCTIVE. Wipes all transactional and operational data for a company
   * (invoices, bills, payments, GL, inventory ledger, contacts, products,
   * etc.) while preserving company, profiles, chart_of_accounts, masters,
   * and onboarding. The caller must be admin and must type the exact
   * company name as confirmation. Atomic — fails completely or succeeds
   * completely.
   */
  resetCompanyData(company_id: string, confirmation: string): Promise<ResetCompanyDataResult>;

  // ── Platform Admin (owner-only, cross-tenant) — Phase 20 ──
  /** True only for platform owners (platform_admins allow-list). */
  isPlatformAdmin(): Promise<boolean>;
  /** Cross-tenant platform metrics. Server-side refuses non-admins. */
  getDashboard(): Promise<AdminDashboard>;
  /** phase141 — owner-only insights (each RPC refuses non-owners). */
  overview(days: number): Promise<AdminOverview>;
  listUsers(p: { search?: string; filter?: AdminUserFilter; limit?: number; offset?: number }): Promise<AdminPage<AdminUserRow>>;
  listCompanies(p: { search?: string; filter?: AdminCompanyFilter; country?: string | null; limit?: number; offset?: number }): Promise<AdminPage<AdminCompanyRow>>;
  companyDetail(id: string): Promise<AdminCompanyDetail | null>;
  recentSignups(since: string): Promise<AdminSignup[]>;
  /** phase142 — Control Center. */
  overviewRange(from: string, to: string): Promise<AdminOverviewRange>;
  businesses(q: AdminBusinessesQuery): Promise<AdminBusinessesPage>;
  businessDetail(id: string): Promise<AdminBusinessDetail | null>;
  /** phase151 — a company's access state, and the owner's two billing actions. */
  companyAccess(id: string): Promise<CompanyAccess | null>;
  extendFreePeriod(id: string, until: string, reason?: string): Promise<CompanyAccess>;
  setBillingExempt(id: string, exempt: boolean, reason?: string): Promise<CompanyAccess>;
}

// ── phase165/166 — HRMS H2 leave engine ─────────────────────────────────────
export type LeavePayKind = 'paid' | 'unpaid' | 'partly_paid';
export type LeaveStatus = 'pending' | 'approved' | 'rejected' | 'returned' | 'cancelled';
export type LeaveHalf = 'none' | 'first' | 'second';
export interface LeaveType {
  id: string; company_id: string; code: string; name: string; name_ar: string | null; pay_kind: LeavePayKind;
  needs_balance: boolean; requires_document: boolean; allow_half_day: boolean; max_days_per_request: number | null;
  gender_only: 'male' | 'female' | null; color: string | null; is_active: boolean; sort_order: number;
}
export interface LeavePolicy {
  id: string; company_id: string; leave_type_id: string; name: string;
  country_code: string | null; branch_id: string | null; employment_type: string | null; department: string | null;
  accrual: 'annual' | 'monthly' | 'none'; entitlement_days: number; service_bands: { from_month: number; days: number }[] | null;
  min_service_months: number; probation_allowed: boolean; carry_forward_max: number | null; carry_forward_expiry_months: number | null;
  max_balance: number | null; allow_negative: boolean; negative_limit: number; count_weekends: boolean; count_holidays: boolean;
  pay_bands: { days: number; pay_pct: number }[] | null; document_after_days: number | null;
  needs_verification: boolean; source_note: string | null; is_active: boolean;
}
export interface Holiday { id: string; company_id: string; branch_id: string | null; date: string; name: string; name_ar: string | null }
/** phase181 — leave templates: standard types, and one pack per country (India: by state, later). */
export type LeaveTemplatePack = 'basic' | 'ae_mainland' | 'sa' | 'bh' | 'om' | 'kw' | 'qa';
/** The leave template for a company's country, if StockBolt has one. */
export function leaveTemplateFor(country_code: string | null | undefined): LeaveTemplatePack | null {
  const c = (country_code ?? '').toUpperCase();
  if (c === 'AE') return 'ae_mainland';
  return c === 'SA' || c === 'BH' || c === 'OM' || c === 'KW' || c === 'QA' ? (c.toLowerCase() as LeaveTemplatePack) : null;
}

export interface HrSettings {
  company_id: string; weekend_days: number[]; leave_year_start_month: number;
  approval_chain: ('manager' | 'branch_manager' | 'hr')[]; escalate_after_days: number;
  // phase167 — payroll rules (P1, P2; gratuity_rule read by phase168). NULL rule = by country.
  pay_day_basis?: PayDayBasis; unpaid_base?: UnpaidBase; gratuity_rule?: GratuityRule | null;
  /** phase180 — the company's changes to the rule's figures (only what differs). */
  gratuity_params?: Partial<GratuityParams> | null;
  /** phase184 — the company's changes to the country overtime rates (only what differs). */
  overtime_params?: Partial<OvertimeParams> | null;
}
export interface LeaveBalance {
  as_of: string; policy_id: string | null; policy_name: string | null; accrual: string | null; needs_verification: boolean | null;
  opening: number; accrued: number; adjusted: number; expired: number; taken: number; encashed: number;
  balance: number; pending: number; available: number;
}
export interface MyLeaveBalance extends LeaveBalance {
  leave_type_id: string; leave_type: string; leave_type_ar: string | null; code: string; needs_balance: boolean;
  allow_half_day: boolean; requires_document: boolean; pay_kind: LeavePayKind; max_days_per_request: number | null;
}
export interface MyLeaveRequest {
  id: string; leave_type_id: string; leave_type: string; date_from: string; date_to: string; half_day: LeaveHalf; days: number;
  status: LeaveStatus; reason: string | null; last_note: string | null;
}
export interface MyLeave { employee_id: string | null; balances: MyLeaveBalance[]; requests: MyLeaveRequest[] }
export interface LeaveInboxRow {
  id: string; employee_id: string; employee: string; code: string | null; branch: string | null; department: string | null;
  leave_type: string; leave_type_id: string; date_from: string; date_to: string; half_day: LeaveHalf; days: number;
  reason: string | null; step: number; steps: number; step_kind: 'manager' | 'branch_manager' | 'hr';
  waiting_since: string; escalated: boolean; has_document: boolean;
}
export interface LeaveCalendarRow {
  id: string; employee_id: string; employee: string; code: string | null; branch_id: string | null; branch: string | null;
  department: string | null; leave_type: string; color: string | null; date_from: string; date_to: string;
  half_day: LeaveHalf; days: number; status: LeaveStatus;
}
export interface LeaveRequestRow {
  id: string; employee_id: string; leave_type_id: string; date_from: string; date_to: string; half_day: LeaveHalf;
  days: number; reason: string | null; status: LeaveStatus; current_step: number;
  chain: { kind: string; employee_id: string | null; delegate_id?: string | null }[]; created_at: string; decided_at: string | null;
}
export interface LeaveStepRow {
  id: string; request_id: string; step_no: number; kind: string | null; action: string;
  by_employee: string | null; to_employee: string | null; note: string | null; created_at: string;
}
export interface HrContext { employee_id: string | null; name: string | null; is_manager: boolean; is_hr: boolean; pending_approvals: number; weekend_days: number[] }
export interface LeaveSubmit { employee_id: string; leave_type_id: string; date_from: string; date_to: string; half_day: LeaveHalf; reason?: string | null }

export interface LeaveAPI {
  context(): Promise<HrContext>;
  myLeave(): Promise<MyLeave>;
  balance(employee_id: string, leave_type_id: string, as_of?: string): Promise<LeaveBalance>;
  countDays(employee_id: string, leave_type_id: string, from: string, to: string, half: LeaveHalf): Promise<number>;
  submit(input: LeaveSubmit): Promise<string>;
  act(request_id: string, action: 'approve' | 'reject' | 'return' | 'delegate', note?: string | null, to_employee_id?: string | null): Promise<{ status: LeaveStatus; step?: number }>;
  resubmit(request_id: string, from: string, to: string, half: LeaveHalf, reason?: string | null): Promise<void>;
  cancel(request_id: string, note?: string | null): Promise<void>;
  /** HR: leave already agreed (paper, history) — approved at once. */
  record(input: LeaveSubmit): Promise<string>;
  /** HR: opening balance, +/- adjustment, encashment (days paid out). */
  adjust(employee_id: string, leave_type_id: string, kind: 'opening' | 'adjustment' | 'encashment', days: number, date: string, note: string): Promise<void>;
  inbox(): Promise<LeaveInboxRow[]>;
  calendar(from: string, to: string, branch_id?: string | null): Promise<LeaveCalendarRow[]>;
  /** HR (payroll.read): requests in a date window, newest first. */
  listRequests(from: string, to: string): Promise<LeaveRequestRow[]>;
  /** Employee page (2026-12): one person's requests, newest first (RLS decides who may read). */
  listForEmployee(employee_id: string): Promise<LeaveRequestRow[]>;
  steps(request_id: string): Promise<LeaveStepRow[]>;
  // Configuration (payroll.write)
  listTypes(): Promise<LeaveType[]>;
  saveType(row: Partial<LeaveType> & { company_id: string; name: string; code: string }): Promise<void>;
  listPolicies(): Promise<LeavePolicy[]>;
  savePolicy(row: Partial<LeavePolicy> & { company_id: string; leave_type_id: string; name: string }): Promise<void>;
  deletePolicy(id: string): Promise<void>;
  listHolidays(year: number): Promise<Holiday[]>;
  addHoliday(row: { company_id: string; date: string; name: string; name_ar?: string | null; branch_id?: string | null }): Promise<void>;
  deleteHoliday(id: string): Promise<void>;
  getSettings(): Promise<HrSettings | null>;
  saveSettings(row: HrSettings): Promise<void>;
  installTemplate(pack: LeaveTemplatePack): Promise<{ types_added: number; policies_added: number }>;
  /** phase181 — the company's own emergency leave: N paid days a year; 0 switches it off. */
  setEmergencyLeave(days: number): Promise<{ enabled: boolean; days: number }>;
  setBranchManager(branch_id: string, employee_id: string | null): Promise<void>;
}
