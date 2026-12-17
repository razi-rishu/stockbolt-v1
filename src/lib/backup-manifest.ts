/**
 * What a company backup contains — and, just as importantly, what it does not.
 *
 * THE TRAP THIS MANIFEST EXISTS TO AVOID
 * The obvious way to build "export everything" is to list the tables that have
 * a `company_id` and loop over them. That would be wrong, and wrong silently:
 * every line-item table (`invoice_items`, `vendor_bill_items`, and eleven
 * siblings) has NO `company_id` — it is scoped through its parent document.
 * A backup built that way saves every invoice header without a single line on
 * it. It downloads, it opens, it looks complete, and it is worthless.
 *
 * So the list is explicit and auditable rather than derived, and a regression
 * test compares it against the live schema so a NEW table cannot quietly be
 * left out of everyone's backup.
 *
 * TENANT SAFETY
 * Every table here has RLS enabled (verified against the live database), and
 * the export runs as the signed-in user through the ordinary authenticated
 * client — never the service key. The rows a user can export are exactly the
 * rows they could already read in the app; the backup adds reach, not access.
 */

/** Tables the backup reads, in dependency order (parents before children) so
 *  the file reads sensibly and a future importer can walk it top to bottom. */
export const BACKUP_TABLES: readonly string[] = [
  // ── Identity & configuration ──────────────────────────────────────────
  'companies',
  'profiles',
  'roles',
  'role_permissions',
  'user_permission_overrides',
  'company_invites',
  'document_sequences',
  'print_templates',
  'print_template_defaults',
  'notifications',

  // ── Master data ───────────────────────────────────────────────────────
  'chart_of_accounts',
  'tax_rates',
  'tax_profiles',
  'exchange_rates',
  'payment_methods',
  'price_levels',
  'units_of_measure',
  'categories',
  'brands',
  'warehouses',
  'salespeople',
  'geographic_regions',
  'geographic_areas',
  'contacts',
  'billing_addresses',

  // ── Catalogue ─────────────────────────────────────────────────────────
  'products',
  'product_units',
  'product_price_levels',
  'product_compatibility',
  'product_serials',
  'product_supplier_codes',
  'vehicle_makes',
  'vehicle_engines',

  // ── Projects / jobs ────────────────────────────────────────────
  // Listed before Sales and Purchasing on purpose: the documents in those
  // sections carry a project_id that points here, so a reader restoring by
  // hand meets the parent before the rows that reference it.
  'projects',

  // ── Sales ─────────────────────────────────────────────────────────────
  'sales_quotes',        'sales_quote_items',
  'sales_orders',        'sales_order_items',
  'delivery_notes',      'delivery_note_items',
  'invoices',            'invoice_items',
  'credit_notes',        'credit_note_items',
  'sales_returns',       'sales_return_items',
  'payments',
  'payment_allocations',
  'pos_sessions',

  // ── Purchasing ────────────────────────────────────────────────────────
  'purchase_orders',     'purchase_order_items',
  'goods_receipts',      'goods_receipt_items',
  'vendor_bills',        'vendor_bill_items',
  'vendor_bill_landed_costs',
  'debit_notes',         'debit_note_items',
  'purchase_returns',    'purchase_return_items',
  'expenses',            'expense_items',

  // ── Inventory ─────────────────────────────────────────────────────────
  'stock_ledger',
  'stock_transfers',     'stock_transfer_items',
  'stock_repacks',       'stock_repack_items',
  'inventory_adjustments', 'inventory_adjustment_items',
  'deferred_cogs_queue',

  // ── Accounting ────────────────────────────────────────────────────────
  'journal_entries',
  'general_ledger',
  'bank_accounts',
  'bank_transfers',
  'bank_reconciliations',
  'pdc_cheques',
  'fiscal_year_closes',
  'fixed_assets',
  'depreciation_entries',
  'amortization_schedules',
  'amortization_entries',

  // ── Tax & compliance ──────────────────────────────────────────────────
  'tax_filings',
  'tds_sections',
  'tds_deductions',
  'e_invoice_documents',
  'einvoice_send_attempts',
  'einvoice_inbound_documents',
  'eway_bills',

  // ── Payroll ───────────────────────────────────────────────────────────
  'employees',
  'employee_loans',
  'payroll_runs',
  'payroll_run_items',
  'leave_salary_payments',
  'social_schemes',                // phase182
  'payroll_social_contributions',
  'social_insurance_payments',
  'payroll_gratuity_accruals',
  // Records added by phase163-183. The HR rows reach only a user who may
  // read HR or payroll; for anyone else they come back empty.
  'employee_salary',
  'employee_events',
  'employee_documents',            // the list; the files stay in storage
  'employee_exits',
  'employee_assets',               // phase223: company property held by staff
  'employee_loan_recoveries',
  'salary_components',
  'payroll_line_components',
  'hr_settings',
  'holidays',
  'leave_types',
  'leave_policies',
  'leave_requests',
  'leave_request_steps',
  'leave_ledger',

  // ── Subscription & records ────────────────────────────────────────────
  'subscriptions',
  'subscription_payments',
  'subscription_history',
  'attachments',
  'audit_logs',

  // ── Added 2026-11 (tables created after this list was last updated) ───
  'branches',
  'profile_branches',
  'company_configurations',
  'inventory_settings',
  'fixed_asset_purchases',

  // ── Help & Support / agreements (phase133, phase135) ──────────────────
  // RLS limits these to the EXPORTING user's own rows: an administrator's
  // backup holds their own support requests and agreement history, never a
  // colleague's private ticket.
  'support_tickets',
  'support_messages',
  'support_attachments',
  'support_activity',
  'legal_events',

  // ── Approvals (phase144-150) ──────────────────────────────────────────
  // Closed to direct reads, so these four come from one read-only function,
  // export_approval_records (phase159b); see BACKUP_VIA_FUNCTION.
  'approval_rules',
  'approval_authorities',
  'approval_requests',
  'approval_steps',
] as const;

/** Backed-up tables read through a database function instead of a select,
 *  because app users cannot read them directly. Function → its tables. */
export const BACKUP_VIA_FUNCTION: Readonly<Record<string, string>> = {
  approval_rules:       'export_approval_records',
  approval_authorities: 'export_approval_records',
  approval_requests:    'export_approval_records',
  approval_steps:       'export_approval_records',
};

/**
 * The backed-up tables that have NO `company_id` column — they are scoped
 * through a parent row instead (a line item through its document, a company
 * through its own id).
 *
 * The export relies on RLS for tenant scoping either way. For the tables that
 * DO carry `company_id` it also adds an explicit `.eq('company_id', ...)` as
 * defence in depth, so a future RLS mistake degrades to "empty backup" rather
 * than "someone else's books". These are the ones that filter cannot be
 * applied to, listed rather than discovered so the adapter does not have to
 * probe the schema at runtime.
 */
export const BACKUP_UNSCOPED: ReadonlySet<string> = new Set([
  'companies',
  'user_permission_overrides',
  'tax_profiles',
  'product_price_levels',
  'product_compatibility',
  'sales_quote_items',
  'sales_order_items',
  'delivery_note_items',
  'invoice_items',
  'credit_note_items',
  'sales_return_items',
  'purchase_order_items',
  'goods_receipt_items',
  'vendor_bill_items',
  'debit_note_items',
  'purchase_return_items',
  'expense_items',
  'stock_transfer_items',
  'inventory_adjustment_items',
  // Scoped through their ticket / the user (RLS), no company_id column.
  'support_messages',
  'support_attachments',
  'support_activity',
  'legal_events',
]);

/**
 * Deliberately excluded, each with the reason. Kept as data rather than prose
 * so the regression test can assert that every live table is either backed up
 * or listed here — "we forgot it" and "we decided against it" must not look
 * the same.
 */
export const BACKUP_EXCLUSIONS: Readonly<Record<string, string>> = {
  // Platform-owned, not the tenant's data.
  platform_admins:         'platform staff list, not tenant data',
  subscription_plans:      'the price list is ours, identical for every tenant',
  payment_provider_configs:'our PayPal credentials, not the tenant\'s',
  api_rate_buckets:        'transient rate-limiter state, meaningless once exported',
  webhook_logs:            'delivery diagnostics, not business records',

  // Shared reference data that belongs to no tenant.
  vehicle_generations:     'shared vehicle catalogue, not tenant-owned',
  vehicle_models:          'shared vehicle catalogue, not tenant-owned',
  vehicle_variants:        'shared vehicle catalogue, not tenant-owned',

  // Secrets hygiene: the row holds a SHA-256 of a key the user can never see
  // again anyway. Exporting hashes gives the owner nothing and puts credential
  // material in a file that will be emailed around.
  api_keys:                'contains key hashes; useless to restore, unwise to circulate',

  // Provider and tax-authority connections: they point at stored secrets and
  // must be set up again anyway. The e-invoices themselves are backed up.
  einvoice_provider_accounts: 'provider connection, must be connected again',
  einvoice_provider_events: 'raw provider messages, not business records',
  zatca_devices:           'ZATCA device keys and certificate, must be onboarded again',

  // A request log, not a business record; can dwarf the real data.
  api_request_log:         'API access log, not business data',

  // Platform-owned (phase133, phase135).
  support_operators:       'StockBolt support staff list, not tenant data',
  legal_documents:         'our published legal documents, identical for every tenant',

  // Platform-owned (phase35 billing, company deletion tool).
  billing_settings:        'our payment settings, no company column',
  applied_migrations:      'our record of database updates (phase214), not tenant data',
  platform_deletion_log:   'our record of deleted companies, not business records',
  legal_settings:          'platform enforcement switch, not tenant data',

  // A half-finished setup wizard, replaced as soon as setup completes.
  setup_drafts:            'transient setup-wizard draft, not business records',
} as const;
