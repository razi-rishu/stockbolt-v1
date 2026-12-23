# StockBolt v1 — Document 2: Complete Database Schema

**Status:** Final draft for review
**Scope:** v1 (Sales, Purchases, Inventory, Banking, Accounts, POS, Reports, Multi-warehouse, Bilingual EN/AR)
**Database:** PostgreSQL (works in Supabase cloud + self-hosted Docker)
**Naming:** snake_case throughout
**Money:** `numeric(15,2)` always
**Quantity:** `numeric(15,3)` always
**IDs:** UUID v4, generated client-side

---

## Schema Principles (Apply To Every Table)

1. Every table has: `id UUID PK`, `company_id UUID FK`, `created_at`, `updated_at` (auto-updated via trigger)
2. Every foreign key is intentional with `ON DELETE` rule (RESTRICT for transactional, CASCADE for child tables)
3. Bilingual fields use `_ar` suffix
4. Status fields use `text` + `CHECK` constraint (DB rejects bad values)
5. `company_id` enforced by Row Level Security in cloud mode
6. **No cached aggregates** — `paid_amount`, `outstanding_balance`, `stock_value` are always derived from ledgers, never stored
7. Indexes on all FKs + filterable fields

---

## SECTION A — CORE / TENANCY

### `companies`
The root tenant. One row per signup. Everything else hangs off this.

| Column | Type | Notes |
|---|---|---|
| id | UUID PK | |
| name | text NOT NULL | English company name |
| name_ar | text | Arabic company name |
| country_code | text NOT NULL | 'AE', 'SA', 'KW', 'BH', 'OM', 'QA', 'IN' |
| currency | text NOT NULL | 'AED', 'SAR', 'INR', etc. |
| tax_id | text | TRN/VAT number/GSTIN |
| is_tax_registered | bool DEFAULT false | |
| legal_form | text | global05 (Global Phase 2). NULL or one of: sole_proprietorship, partnership, llp, private_limited, public_limited, one_person_company, llc, free_zone_entity, branch_of_foreign_company, civil_company, joint_stock_company, nonprofit, government, other. The UI offers the country's subset (`legal-structure.ts`) |
| legal_name | text | global05. Registered legal name when it differs from `name` (≤ 200) |
| registration_number | text | global05. GCC: trade licence / CR no. (free text). India: CIN for private/public limited and OPC, LLPIN (AAA-0000) for LLP — format CHECKed (`companies_india_registration_format`) (≤ 50) |
| registration_authority | text | global05. Issuing body (≤ 120) |
| incorporation_date | date | global05. 1800-01-01 … 2100-12-31 |
| branch_restriction_enabled | bool NOT NULL DEFAULT false | global06 (Phase 6). Turns branch enforcement on for this company. Only an admin may change it (trigger). Off until production activation is approved |
| address | text | |
| address_ar | text | |
| city | text | |
| state | text | Required for India GST place-of-supply |
| phone | text | |
| email | text | |
| logo_url | text | Public URL or storage path |
| fiscal_year_start | date NOT NULL DEFAULT '2024-01-01' | |
| base_currency | text NOT NULL | Same as currency for v1 |
| period_lock_date | date | No posting on/before this date |
| allow_future_dating | bool DEFAULT false | |
| costing_method | text NOT NULL DEFAULT 'mac' | CHECK IN ('mac'). v2 will add 'fifo'. LIFO permanently excluded. |
| cogs_deferral_enabled | bool DEFAULT true | When TRUE, sales of products without a MAC defer COGS to the deferred_cogs_queue. Always TRUE in v1. |
| prices_inclusive_of_tax | bool DEFAULT false | |
| created_at | timestamptz | |
| updated_at | timestamptz | |
| credit_limit_mode | text NOT NULL DEFAULT 'warn' | phase217. CHECK IN ('warn','block'). 'block' refuses confirming an invoice over the customer's limit; company admins may, and it is logged |

### `profiles`
User accounts. Linked to Supabase Auth in cloud mode.

| Column | Type | Notes |
|---|---|---|
| id | UUID PK | Matches `auth.users.id` in cloud |
| company_id | UUID FK → companies | RESTRICT |
| full_name | text NOT NULL | |
| email | text NOT NULL | |
| role | text NOT NULL DEFAULT 'admin' | CHECK IN ('admin', 'accountant', 'sales', 'counter', 'viewer') |
| assigned_warehouse_id | UUID FK → warehouses | NULLABLE; for sales/counter staff |
| branch_access | text NOT NULL DEFAULT 'unrestricted' | global06. 'unrestricted' or 'restricted'. When the company's enforcement is on, a restricted non-admin sees only the warehouses of the branches in `profile_branches` (zero assignments = zero branch-scoped access) and cannot read the company-wide GL / journal entries or company-wide report functions. Admins are never restricted. Only an admin may change it |
| phone | text | |
| is_active | bool DEFAULT true | |
| last_login_at | timestamptz | |
| created_at | timestamptz | |
| updated_at | timestamptz | |

### `audit_logs`
Append-only log of every significant action. Never deleted.

| Column | Type | Notes |
|---|---|---|
| id | UUID PK | |
| company_id | UUID FK | |
| user_id | UUID FK → profiles | NULLABLE for system actions |
| action | text NOT NULL | 'create', 'update', 'delete', 'post_gl', 'reverse_gl', 'login', 'void' |
| entity_type | text NOT NULL | 'invoice', 'bill', 'payment', etc. |
| entity_id | UUID | |
| old_data | jsonb | |
| new_data | jsonb | |
| metadata | jsonb | Free-form context |
| created_at | timestamptz | |

---

## SECTION B — MASTER DATA

### `warehouses`
Physical locations holding inventory.

| Column | Type | Notes |
|---|---|---|
| id | UUID PK | |
| company_id | UUID FK | |
| code | text NOT NULL | Short code, e.g. 'WH-MAIN' |
| name | text NOT NULL | |
| name_ar | text | |
| address | text | |
| city | text | |
| phone | text | |
| is_default | bool DEFAULT false | One row per company is default |
| is_active | bool DEFAULT true | |
| created_at, updated_at | | |

UNIQUE (company_id, code). At least one warehouse must exist per company (enforced in app, not DB).

### `categories`
Hierarchical product categorization (e.g., Brakes → Brake Pads → Front).

| Column | Type | Notes |
|---|---|---|
| id | UUID PK | |
| company_id | UUID FK | |
| parent_id | UUID FK → categories | NULLABLE; self-reference for tree |
| name | text NOT NULL | |
| name_ar | text | |
| sort_order | int DEFAULT 0 | |
| is_active | bool DEFAULT true | |
| created_at, updated_at | | |

### `brands`
Bosch, Mahle, Mann, Mercedes Genuine, etc.

| Column | Type | Notes |
|---|---|---|
| id | UUID PK | |
| company_id | UUID FK | |
| name | text NOT NULL | |
| name_ar | text | |
| logo_url | text | |
| sku_code | text | phase222. Short code generated SKUs start with (BOS). Capitals and digits, at most 10. Required by the screens when the part rules are on; NULL on older brands. Changing it never changes a product's SKU |
| is_active | bool DEFAULT true | |
| created_at, updated_at | | |

UNIQUE (company_id, name)
UNIQUE (company_id, sku_code) where a code is set

### `units_of_measure`
PCS, SET, KG, LITRE, BOX.

| Column | Type | Notes |
|---|---|---|
| id | UUID PK | |
| company_id | UUID FK | |
| code | text NOT NULL | 'PCS' |
| name | text NOT NULL | 'Pieces' |
| name_ar | text | |
| allows_decimals | boolean | phase155. NULL = guessed from the code (PCS, NOS, SET, BOX… whole; KG, LTR… decimals). Checked only while packs are on |
| created_at, updated_at | | |

UNIQUE (company_id, code)

### `inventory_settings`
phase153 — the optional inventory features a company shows (menus and product fields). Presentation only (except packs_enabled, phase155): no posting or report reads it, and switching a feature off deletes nothing. **No row = every feature on** (all companies that existed before phase153). New companies get a row with transfers and shelf locations off.

| Column | Type | Notes |
|---|---|---|
| company_id | UUID PK, FK → companies | ON DELETE CASCADE |
| transfers_enabled | boolean NOT NULL DEFAULT true | Stock transfers menu |
| reorder_enabled | boolean NOT NULL DEFAULT true | Minimum / maximum stock, Reorder report |
| barcodes_enabled | boolean NOT NULL DEFAULT true | Barcode field |
| brands_enabled | boolean NOT NULL DEFAULT true | Brands and categories |
| shelf_enabled | boolean NOT NULL DEFAULT true | Aisle / bin |
| packs_enabled | boolean NOT NULL DEFAULT **false** | phase155. Buying and selling in packs. Off for every company until it turns it on; cannot be turned off while open documents use packs |
| repack_enabled | boolean NOT NULL DEFAULT **false** | phase157. Repack documents |
| hidden_product_fields | text[] NOT NULL DEFAULT '{}' | phase203. Industry product fields (`products.attributes`) the company turned off. At most 50 |
| updated_by, created_at, updated_at | | |

RLS: read by the company; insert / update need `settings.write`; no client delete.

### `stock_repacks` / `stock_repack_items`
phase157 — one stocked product made from others (Document 3 C5). Header: company_id, repack_number (unique per company, `RPK-`), date, warehouse_id, status `draft|confirmed|void`, output_product_id, output_quantity (base units), notes, void fields, created_by. Items: company_id, repack_id, kind `input|waste`, product_id, quantity (base units), sort_order. Costs are not stored here: they are the stock ledger rows (`related_doc_type = 'stock_repack'`).

RLS: company, `inventory.write` to write, branch by warehouse. Clients write drafts only (guard triggers); `confirm_stock_repack` / `void_stock_repack` run as ledger_writer.

### `product_units`
phase155 — packs: a named value of a product's base unit (BOX = 12 PCS, "200 g" = 0.2 KG). Optional (`inventory_settings.packs_enabled`). Stock, cost and returnable quantities are always in the base unit; a pack only says how a document line was written.

| Column | Type | Notes |
|---|---|---|
| id | UUID PK | |
| company_id, product_id | UUID NOT NULL FK | |
| name, name_ar | text | BOX, 200 g |
| unit_id | UUID FK → units_of_measure | Optional |
| factor | numeric(18,6) NOT NULL > 0 | Base units in one pack. Locked once a document used it |
| selling_price, purchase_price | numeric | Price of one pack; NULL = none set |
| barcode | text | Unique with product barcodes in the company |
| for_sales, for_purchases, is_active, sort_order | | |
| created_at, updated_at | | |

RLS: read by the company; write needs `inventory.write`. Stocked goods without serial numbers only. A product's base unit is locked once stock moved and it has packs.

**Line columns** (phase155, all nullable) on `sales_quote_items`, `invoice_items`, `credit_note_items`, `purchase_order_items`, `goods_receipt_items`, `vendor_bill_items`, `debit_note_items`: `product_unit_id`, `unit_factor`, `base_quantity`, `unit_label`. Filled by the `a_pack_line` trigger from the pack; what a client sends is ignored. **NULL = no pack: base quantity is the line quantity.** Quantity and price on the line stay as sold (2 BOX × 100.00); posting functions move `COALESCE(base_quantity, quantity)`.

Old apps: a direct change to a pack line (or a new line for a product with active packs) without the request header `x-stockbolt-units` is refused (`app_update_required`).

phase156 — `record_pack_acceptance(doc_type, doc_id)` writes one `audit_logs` row (`update`, `new_data.packs_accepted`) saying who accepted the document's pack quantities. The text is built from the saved lines, never from the client; needs the document's write permission.

### `vehicle_makes`, `vehicle_models`
Auto-parts-specific. Lookup tables for fitment data.

`vehicle_makes`:
| Column | Type | Notes |
|---|---|---|
| id | UUID PK | |
| company_id | UUID FK | NULLABLE = system-wide list |
| name | text NOT NULL | 'Mercedes-Benz', 'BMW' |
| logo_url | text | |

`vehicle_models`:
| Column | Type | Notes |
|---|---|---|
| id | UUID PK | |
| make_id | UUID FK → vehicle_makes | |
| name | text NOT NULL | 'E-Class' |
| chassis_code | text | 'W213' |

### `products`
The most important master table. Auto-parts-rich; the auto-parts columns (oe_number, replacement_numbers, quality_tier, compatibility) show only to companies with the Automotive Parts Catalog module, and other industries get their own fields through `attributes` (phase203).

| Column | Type | Notes |
|---|---|---|
| id | UUID PK | |
| company_id | UUID FK | |
| sku | text NOT NULL | Internal SKU, unique per company |
| barcode | text | |
| name | text NOT NULL | |
| name_ar | text | |
| description | text | |
| description_ar | text | |
| oe_number | text | Main part number (OEM), stored as typed |
| replacement_numbers | text[] | Cross-references: other numbers for the same part |
| country_of_origin | text | Shown as "Make (country of origin)"; not the vehicle make |
| no_part_number | bool DEFAULT false | phase222. The item has no part number (oil, tools) |
| shared_number_ok | bool DEFAULT false | phase222. Kept as a separate item on purpose although another item of the brand has the same number |
| brand_id | UUID FK → brands | |
| category_id | UUID FK → categories | |
| unit_id | UUID FK → units_of_measure | |
| quality_tier | text | CHECK IN ('genuine','oem','premium','economy', NULL) |
| selling_price | numeric(15,2) DEFAULT 0 | Default retail price |
| tax_category | text DEFAULT 'standard' | 'standard', 'zero_rated', 'exempt' |
| min_stock_level | numeric(15,3) DEFAULT 0 | Default, can override per-warehouse |
| max_stock_level | numeric(15,3) | |
| requires_serial | bool DEFAULT false | High-value items |
| weight_kg | numeric(10,3) | For shipping |
| image_urls | text[] | |
| is_active | bool DEFAULT true | |
| attributes | jsonb NOT NULL DEFAULT '{}' | phase203. Extra details from the industry presets in `src/lib/product-attributes.ts` (construction: grade, size, material, colour; IT: model number, warranty…). Flat object of short values, at most 4,000 bytes. Descriptive only: no posting, stock or cost logic reads it |
| created_at, updated_at | | |

UNIQUE (company_id, sku)
INDEX on oe_number, name, name_ar (for fast search)
GIN INDEX on part_number_keys(oe_number, replacement_numbers); INDEX on (company_id, upper(btrim(sku)))

**Part rules (phase222, decided 2026-12-16).** For auto-parts companies only, trigger `part_rules` refuses an insert, or a change of SKU, number, brand or type, unless: the SKU is filled and unused (capitals and outer spaces ignored); goods have a brand with a `sku_code`; goods have a part number or `no_part_number`; and none of the item's numbers is already a part or cross-reference number of another item **of the same brand**. Numbers compare without spaces, dashes or capitals (`part_number_key`). With `shared_number_ok` the repeat is allowed when name, category or country of origin differs. The same number on another brand is always allowed. Products without a change to those fields always save, so items from before the rules keep working. Refusal codes: `part_sku`, `part_brand`, `brand_code`, `part_number`, `part_dup`, `part_same`.
On when `_part_rules_on(company)`: `inventory_settings.part_rules_enabled`, or when that is NULL, whether the business setup includes `automotive_catalog`. Never on for a setup without it, or with `brands_enabled` off. A company that never finished the setup starts with it off. The forms ask `my_part_rules()` and `check_part(sku, brand, numbers, exclude)`.
**NOTE:** `cost_price` and `stock_quantity` are **NOT stored here**. They're derived per-warehouse from `stock_ledger` and from the COGS strategy. **One source of truth.**

### `product_compatibility`
Vehicle fitment per product. One product can fit many vehicles.

| Column | Type | Notes |
|---|---|---|
| id | UUID PK | |
| product_id | UUID FK → products ON DELETE CASCADE | |
| make_id | UUID FK → vehicle_makes | |
| model_id | UUID FK → vehicle_models | NULLABLE (fits all models of make) |
| year_from | int | NULLABLE |
| year_to | int | NULLABLE |
| engine | text | '2.0 Turbo', 'M276 V6' |
| notes | text | |

INDEX (product_id), INDEX (make_id, model_id, year_from, year_to)

### `product_supplier_codes`
Maps your SKU to supplier-specific part numbers.

| Column | Type | Notes |
|---|---|---|
| id | UUID PK | |
| product_id | UUID FK → products ON DELETE CASCADE | |
| supplier_id | UUID FK → contacts | |
| supplier_sku | text NOT NULL | Their part number |
| last_purchase_price | numeric(15,2) | Auto-updated on bills |
| last_purchase_date | date | |
| created_at, updated_at | | |

UNIQUE (product_id, supplier_id)

### `product_serials`
Individual unit tracking for serial-tracked products.

| Column | Type | Notes |
|---|---|---|
| id | UUID PK | |
| company_id | UUID FK | |
| product_id | UUID FK | |
| warehouse_id | UUID FK → warehouses | Current location |
| serial_number | text NOT NULL | |
| status | text NOT NULL | CHECK IN ('available', 'reserved', 'sold', 'returned') |
| purchase_bill_id | UUID FK → vendor_bills | NULLABLE |
| sale_invoice_id | UUID FK → invoices | NULLABLE |
| purchase_date | date | |
| sale_date | date | |
| warranty_expiry | date | |
| notes | text | |
| created_at, updated_at | | |

UNIQUE (company_id, product_id, serial_number)

### `price_levels`
Retail / Wholesale / Garage / Distributor — each with markup logic.

| Column | Type | Notes |
|---|---|---|
| id | UUID PK | |
| company_id | UUID FK | |
| name | text NOT NULL | 'Retail', 'Garage Wholesale' |
| name_ar | text | |
| markup_percent | numeric(7,2) | e.g., 35.00 means cost + 35% |
| is_default | bool DEFAULT false | |
| sort_order | int DEFAULT 0 | |
| is_active | bool DEFAULT true | |

### `product_price_levels`
Optional: per-product override of price-level pricing. If absent, uses markup formula.

| Column | Type | Notes |
|---|---|---|
| id | UUID PK | |
| product_id | UUID FK ON DELETE CASCADE | |
| price_level_id | UUID FK | |
| price | numeric(15,2) NOT NULL | |

UNIQUE (product_id, price_level_id)

---

## SECTION C — CONTACTS (Customers + Suppliers)

### `contacts`
One table for both customers and suppliers (many businesses are both).

| Column | Type | Notes |
|---|---|---|
| id | UUID PK | |
| company_id | UUID FK | |
| code | text | Optional internal code, e.g. 'C-0001' |
| name | text NOT NULL | |
| name_ar | text | |
| type | text NOT NULL | CHECK IN ('customer', 'supplier', 'both') |
| email | text | |
| phone | text | |
| mobile | text | |
| currency | text NOT NULL | Defaults to company currency |
| tax_id | text | TRN/GSTIN |
| address_street | text | |
| address_city | text | |
| address_state | text | Required for India GST |
| address_country | text | |
| address_postal | text | |
| billing_address_ar | text | Bilingual address block |
| contact_person_name | text | |
| contact_person_phone | text | |
| contact_person_email | text | |
| credit_limit | numeric(15,2) DEFAULT 0 | 0 = no limit check. What happens over it: `companies.credit_limit_mode` (phase217) |
| payment_terms_days | int DEFAULT 0 | 0 = COD, 30 = Net 30 |
| default_price_level_id | UUID FK → price_levels | |
| is_active | bool DEFAULT true | |
| is_walk_in | bool NOT NULL DEFAULT false | phase225: the company's walk-in customer. At most one per company (unique partial index `contacts_one_walk_in`). The till makes it on the first cash or card sale with no customer picked; it can't buy on credit |
| notes | text | |
| created_at, updated_at | | |

INDEX (type, is_active, name)

**NOTE:** `outstanding_balance` is **NOT stored here**. It's derived from the GL via `getContactBalance(contactId)`. **One source of truth.**

---

## SECTION D — SALES

### `sales_quotes`, `sales_quote_items`
Header + line item pattern (replaces JSONB items array — proper relational structure).

`sales_quotes`:
| Column | Type | Notes |
|---|---|---|
| id | UUID PK | |
| company_id | UUID FK | |
| quote_number | text NOT NULL | UNIQUE per company |
| contact_id | UUID FK → contacts | |
| salesperson_id | UUID FK → profiles | |
| date | date NOT NULL | |
| expiry_date | date | |
| reference | text | |
| price_level_id | UUID FK | |
| currency | text NOT NULL | |
| exchange_rate | numeric(12,6) DEFAULT 1.0 | |
| prices_inclusive | bool DEFAULT false | |
| subtotal | numeric(15,2) | Pre-tax total — stored for performance |
| discount_amount | numeric(15,2) DEFAULT 0 | |
| tax_amount | numeric(15,2) | |
| total_amount | numeric(15,2) NOT NULL | Grand total |
| status | text NOT NULL DEFAULT 'draft' | CHECK IN ('draft','sent','accepted','rejected','expired','partially_invoiced','fully_invoiced','void') |
| invoiced_amount | numeric(15,2) DEFAULT 0 | Sum of invoices created from this |
| terms | text | |
| terms_ar | text | |
| notes | text | |
| created_at, updated_at | | |

UNIQUE (company_id, quote_number)

`sales_quote_items`:
| Column | Type | Notes |
|---|---|---|
| id | UUID PK | |
| quote_id | UUID FK ON DELETE CASCADE | |
| product_id | UUID FK | NULLABLE for ad-hoc lines |
| description | text | Editable per-line override |
| description_ar | text | |
| quantity | numeric(15,3) NOT NULL | |
| unit_id | UUID FK | |
| unit_price | numeric(15,2) NOT NULL | |
| discount_percent | numeric(7,2) DEFAULT 0 | |
| discount_amount | numeric(15,2) DEFAULT 0 | |
| tax_category | text DEFAULT 'standard' | |
| tax_rate | numeric(7,2) | Snapshot of rate at creation |
| tax_amount | numeric(15,2) | |
| line_subtotal | numeric(15,2) | qty × price − discount, pre-tax |
| line_total | numeric(15,2) | with tax |
| sort_order | int | |

INDEX (quote_id)

### `sales_orders`, `sales_order_items`
Same structure as quotes. Adds: `expected_delivery_date date`, `warehouse_id` (default warehouse for fulfillment), `project_id`, `round_off_amount`, `created_by`, `void_reason`, `voided_at`, `voided_by`; the lines carry the pack columns of invoice lines (`product_unit_id`, `unit_factor`, `base_quantity`, `unit_label`) — phase219.

Status in use: `draft → confirmed → closed` (opened again: `confirmed`) or `void`. The CHECK still accepts `partially_fulfilled, fulfilled, partially_invoiced, fully_invoiced`, but nothing sets them: how much is delivered, invoiced and held is **derived**, never stored (Rule 1) — `sales_order_progress(order)` per product, `sales_orders_state()` for the list, `reserved_stock()` per product. Written through `save_sales_order(id, header, items)`. One order per quote; `invoices.source_order_id` links what was invoiced.

Held quantity = ordered − invoiced on confirmed orders. Posts nothing (Doc 3).

### `delivery_notes`, `delivery_note_items`
phase219. What was handed over for one sales order, and to whom. Posts nothing: no stock or GL rows.

`delivery_notes`: `company_id`, `delivery_number` (UNIQUE per company, sequence DLV), `sales_order_id` FK CASCADE, `contact_id` and `warehouse_id` (from the order), `date`, `status` CHECK IN ('draft','delivered','void'), `delivered_by text`, `received_by text`, `notes`, `void_reason`, `voided_at`, `voided_by`, `created_by`, `created_at`, `updated_at`.

`delivery_note_items`: `delivery_note_id` FK CASCADE, `product_id`, `description`, `quantity numeric(15,3) > 0`, pack columns, `sort_order`.

Triggers refuse delivering more than was ordered, changing a delivered note, and deleting anything but a draft. RLS on both. Written through `save_delivery_note(id, header, items)`.

### `invoices`, `invoice_items`
The big one. Source of every AR transaction.

`invoices`:
| Column | Type | Notes |
|---|---|---|
| id | UUID PK | |
| company_id | UUID FK | |
| invoice_number | text NOT NULL | |
| contact_id | UUID FK | |
| salesperson_id | UUID FK → profiles | |
| warehouse_id | UUID FK → warehouses | Where stock was sold from |
| date | date NOT NULL | |
| due_date | date | Auto-calc: date + payment_terms_days |
| reference | text | Customer's PO number |
| price_level_id | UUID FK | |
| currency | text NOT NULL | |
| exchange_rate | numeric(12,6) DEFAULT 1.0 | |
| prices_inclusive | bool DEFAULT false | |
| subtotal | numeric(15,2) | Pre-tax |
| discount_amount | numeric(15,2) DEFAULT 0 | |
| tax_amount | numeric(15,2) | |
| total_amount | numeric(15,2) NOT NULL | |
| status | text NOT NULL DEFAULT 'draft' | CHECK IN ('draft','confirmed','void') |
| source_quote_id | UUID FK → sales_quotes | NULLABLE |
| source_order_id | UUID FK → sales_orders | NULLABLE |
| sale_channel | text DEFAULT 'standard' | 'standard', 'pos_cash', 'pos_card', 'pos_credit' |
| pos_session_id | UUID FK → pos_sessions | NULLABLE; only for POS sales |
| terms | text | |
| terms_ar | text | |
| notes | text | |
| void_reason | text | NULLABLE; required when status='void' |
| voided_at | timestamptz | |
| voided_by | UUID FK → profiles | |
| created_at, updated_at | | |

UNIQUE (company_id, invoice_number)
INDEX (contact_id, date), INDEX (warehouse_id, date), INDEX (status, date)

**Critical:** Status is just `draft / confirmed / void`. The `paid / partial / overdue` states are **derived** at read time:
- `paid_amount` = sum of allocations from `payment_allocations` where `doc_type='invoice'` and `doc_id = invoice.id`
- `outstanding` = `total_amount - paid_amount` (in invoice currency)
- `is_overdue` = `outstanding > 0 AND due_date < today`

`invoice_items`:
Same shape as `sales_quote_items` PLUS:
| Column | Type | Notes |
|---|---|---|
| cost_at_sale | numeric(15,2) | Snapshot of the unit MAC at time of sale (display) |
| cost_total | numeric(15,2) NULL | phase154: exact cost posted for the line. NULL (older lines) = cost_at_sale × quantity |
| serial_id | UUID FK → product_serials | NULLABLE; for serial-tracked items |
| source_expense_item_id | UUID FK → expense_items | phase204. NULLABLE, ON DELETE RESTRICT. An expense line charged back to the customer. Whether an expense line is still to be charged is derived from this link (no live invoice line points at it); a trigger allows only confirmed, charge-marked lines of the invoice's own customer, on one live invoice at a time |

### `credit_notes`, `credit_note_items`
Reduces customer balance. Created from a return or as a direct credit (rebate, error correction).

`credit_notes`:
Same structure as `invoices`, plus:
| Column | Type | Notes |
|---|---|---|
| credit_note_number | text NOT NULL | |
| linked_invoice_id | UUID FK → invoices | NULLABLE; if credit relates to specific invoice |
| reason | text | 'return', 'rebate', 'price_correction', 'damage' |
| restock | bool DEFAULT true | If true, items return to inventory |

UNIQUE (company_id, credit_note_number)

### `sales_returns`
Tracks the physical return event. Generates a credit note + restocks items.

| Column | Type | Notes |
|---|---|---|
| id | UUID PK | |
| company_id | UUID FK | |
| return_number | text NOT NULL | |
| invoice_id | UUID FK → invoices | The invoice being returned against |
| date | date NOT NULL | |
| warehouse_id | UUID FK → warehouses | Where items go back |
| credit_note_id | UUID FK → credit_notes | Auto-created on confirm |
| reason | text | 'wrong_part', 'defective', 'customer_changed_mind' |
| status | text NOT NULL | 'draft', 'confirmed', 'void' |
| notes | text | |
| created_at, updated_at | | |

`sales_return_items`: product_id, qty_returned, condition ('resellable', 'damaged'), restock_warehouse_id

---

## SECTION E — PURCHASES

### `purchase_orders`, `purchase_order_items`
Same structure as sales_orders. Status: `draft, sent, partially_received, received, closed, void`.

Adds: `expected_delivery_date`, `warehouse_id` (intended destination).

### `goods_receipts`, `goods_receipt_items`
GRN — physical receipt of goods. Adds to inventory immediately, creates GRN accrual.

`goods_receipts`:
| Column | Type | Notes |
|---|---|---|
| id | UUID PK | |
| company_id | UUID FK | |
| grn_number | text NOT NULL | |
| purchase_order_id | UUID FK → purchase_orders | NULLABLE for direct receipts |
| supplier_id | UUID FK → contacts | |
| warehouse_id | UUID FK → warehouses | Where stock landed |
| date | date NOT NULL | |
| status | text NOT NULL | 'draft', 'received', 'billed', 'void' |
| billed_amount | numeric(15,2) DEFAULT 0 | Derived; how much has been billed |
| notes | text | |
| created_at, updated_at | | |

`goods_receipt_items`: product_id, qty_received, unit_cost, total_cost, serial_numbers[]

### `vendor_bills`, `vendor_bill_items`
The actual supplier invoice. Clears GRN accrual, creates AP.

`vendor_bills`:
| Column | Type | Notes |
|---|---|---|
| id | UUID PK | |
| company_id | UUID FK | |
| bill_number | text NOT NULL | OUR internal number |
| supplier_bill_number | text | Supplier's invoice number |
| supplier_id | UUID FK → contacts | |
| date | date NOT NULL | |
| due_date | date | |
| reference | text | |
| currency | text NOT NULL | |
| exchange_rate | numeric(12,6) DEFAULT 1.0 | |
| subtotal | numeric(15,2) | |
| discount_amount | numeric(15,2) DEFAULT 0 | |
| tax_amount | numeric(15,2) | |
| total_amount | numeric(15,2) NOT NULL | |
| status | text NOT NULL DEFAULT 'draft' | 'draft', 'confirmed', 'void' |
| linked_grn_id | UUID FK → goods_receipts | NULLABLE |
| notes | text | |
| created_at, updated_at | | |

UNIQUE (company_id, bill_number)

`vendor_bill_items`:
Same as `invoice_items` but `cost_at_sale` not needed. Add: `linked_grn_item_id` to track three-way match.

### `debit_notes`, `debit_note_items`
Mirror of credit_notes. Reduces AP, returns goods to supplier.

UNIQUE (company_id, debit_note_number)

---

## SECTION F — PAYMENTS

### `payments`
Both customer receipts (inbound) and supplier payments (outbound).

| Column | Type | Notes |
|---|---|---|
| id | UUID PK | |
| company_id | UUID FK | |
| payment_number | text NOT NULL | |
| type | text NOT NULL | CHECK IN ('inbound', 'outbound') |
| contact_id | UUID FK → contacts | |
| date | date NOT NULL | |
| amount | numeric(15,2) NOT NULL | Total payment amount |
| currency | text NOT NULL | |
| exchange_rate | numeric(12,6) DEFAULT 1.0 | |
| payment_method_id | UUID FK → payment_methods | |
| bank_account_id | UUID FK → bank_accounts | NULLABLE for cash payments |
| reference | text | Cheque number, transfer reference |
| classification | text NOT NULL | CHECK IN ('against_invoice', 'advance', 'on_account') |
| status | text NOT NULL DEFAULT 'draft' | 'draft', 'confirmed', 'void' |
| notes | text | |
| created_at, updated_at | | |

UNIQUE (company_id, payment_number)
INDEX (contact_id, date), INDEX (type, status)

### `payment_allocations`
Maps a payment to one or more documents (invoices, bills, credit notes, debit notes). One payment can clear multiple invoices.

| Column | Type | Notes |
|---|---|---|
| id | UUID PK | |
| company_id | UUID FK | |
| payment_id | UUID FK → payments ON DELETE CASCADE | |
| doc_type | text NOT NULL | CHECK IN ('invoice', 'vendor_bill', 'credit_note', 'debit_note') |
| doc_id | UUID NOT NULL | References the document (no FK because polymorphic) |
| amount_applied | numeric(15,2) NOT NULL | In payment currency |
| created_at | | |

INDEX (payment_id), INDEX (doc_type, doc_id)

### `payment_methods`
Cash, Bank Transfer, Cheque, Card, Online Gateway. Lookup table.

| Column | Type | Notes |
|---|---|---|
| id | UUID PK | |
| company_id | UUID FK | |
| name | text NOT NULL | |
| name_ar | text | |
| type | text NOT NULL | 'cash', 'bank', 'cheque', 'card', 'online' |
| is_active | bool DEFAULT true | |

---

## SECTION G — BANKING

### `bank_accounts`
Bank accounts and petty cash boxes. Each has its own COA account.

| Column | Type | Notes |
|---|---|---|
| id | UUID PK | |
| company_id | UUID FK | |
| name | text NOT NULL | 'Emirates NBD - AED' |
| name_ar | text | |
| account_type | text NOT NULL | 'bank', 'cash' |
| account_number | text | |
| iban | text | |
| swift_code | text | |
| bank_name | text | |
| branch | text | |
| currency | text NOT NULL | |
| coa_account_id | UUID FK → chart_of_accounts | The GL account this bank maps to |
| opening_balance | numeric(15,2) DEFAULT 0 | At company setup |
| opening_balance_date | date | |
| is_default | bool DEFAULT false | |
| is_active | bool DEFAULT true | |
| created_at, updated_at | | |

**Balance is derived** from GL postings to the linked `coa_account_id`. Not stored.

### `bank_transfers`
Move money between own accounts (e.g., bank → petty cash).

| Column | Type | Notes |
|---|---|---|
| id | UUID PK | |
| company_id | UUID FK | |
| transfer_number | text NOT NULL | |
| from_account_id | UUID FK → bank_accounts | |
| to_account_id | UUID FK → bank_accounts | |
| amount | numeric(15,2) NOT NULL | |
| date | date NOT NULL | |
| reference | text | |
| notes | text | |
| status | text NOT NULL | 'draft', 'confirmed', 'void' |
| created_at, updated_at | | |

### `pdc_cheques`
Post-dated cheques. Status machine drives GL.

| Column | Type | Notes |
|---|---|---|
| id | UUID PK | |
| company_id | UUID FK | |
| pdc_number | text NOT NULL | |
| type | text NOT NULL | 'received' (from customer), 'issued' (to vendor) |
| contact_id | UUID FK | |
| cheque_number | text NOT NULL | The physical cheque number |
| bank_name | text | |
| amount | numeric(15,2) NOT NULL | |
| currency | text NOT NULL | |
| issue_date | date NOT NULL | |
| due_date | date NOT NULL | When cheque can be deposited |
| deposit_account_id | UUID FK → bank_accounts | NULLABLE; populated when deposited |
| status | text NOT NULL DEFAULT 'pending' | CHECK IN ('pending','deposited','cleared','bounced','cancelled','returned') |
| linked_payment_id | UUID FK → payments | NULLABLE; for clear/bounce posting trail |
| notes | text | |
| created_at, updated_at | | |

INDEX (status, due_date)

### `expenses`
Direct expense booking — bypasses vendor bill flow.

| Column | Type | Notes |
|---|---|---|
| id | UUID PK | |
| company_id | UUID FK | |
| expense_number | text NOT NULL | |
| date | date NOT NULL | |
| expense_account_id | UUID FK → chart_of_accounts | The expense account |
| paid_from_account_id | UUID FK → bank_accounts | |
| amount | numeric(15,2) NOT NULL | |
| tax_amount | numeric(15,2) DEFAULT 0 | |
| total_amount | numeric(15,2) NOT NULL | |
| supplier_id | UUID FK → contacts | NULLABLE (for supplier-attributed expenses) |
| related_contact_id | UUID FK → contacts | phase204. NULLABLE. The customer or supplier the cost was for ("Related to"). A tag only: no posting reads it, so it never changes their balance. Charging a customer is done per line (`expense_items.is_billable` + `customer_id`) and onto an invoice line (`invoice_items.source_expense_item_id`) |
| project_id | UUID FK → projects | phase104. NULLABLE; saved by `save_expense_with_items` from phase204 |
| reference | text | |
| description | text NOT NULL | |
| receipt_url | text | Attached scanned receipt |
| status | text NOT NULL DEFAULT 'draft' | 'draft', 'confirmed', 'void' |
| created_at, updated_at | | |

---

## SECTION H — INVENTORY MOVEMENT

### `stock_ledger`
The inventory equivalent of the GL. Every stock movement is a row. **Source of truth for stock.**

| Column | Type | Notes |
|---|---|---|
| id | UUID PK | |
| company_id | UUID FK | |
| product_id | UUID FK | |
| warehouse_id | UUID FK | |
| date | date NOT NULL | |
| type | text NOT NULL | 'purchase', 'sale', 'sales_return', 'purchase_return', 'transfer_out', 'transfer_in', 'adjustment_in', 'adjustment_out', 'opening_balance' |
| quantity | numeric(15,3) NOT NULL | Always POSITIVE; sign comes from `direction` |
| direction | int NOT NULL | +1 or -1 |
| unit_cost | numeric(15,2) NOT NULL | Cost at moment of movement |
| total_cost | numeric(15,2) | quantity × unit_cost |
| running_qty | numeric(15,3) | Snapshot of warehouse qty after movement (for reports) |
| running_avg_cost | numeric(15,2) | MAC after movement |
| related_doc_type | text | 'invoice', 'vendor_bill', 'grn', 'adjustment', 'transfer' |
| related_doc_id | UUID | |
| notes | text | |
| reversal_of_id | UUID FK → stock_ledger | For reversals (no deletes) |
| created_at | | |

INDEX (product_id, warehouse_id, date), INDEX (related_doc_type, related_doc_id)

**Stock quantity per warehouse is always derived:** `SUM(quantity × direction) GROUP BY warehouse_id` excluding reversed rows.

### `stock_transfers`, `stock_transfer_items`
Move stock between warehouses.

`stock_transfers`:
| Column | Type | Notes |
|---|---|---|
| id | UUID PK | |
| company_id | UUID FK | |
| transfer_number | text NOT NULL | |
| from_warehouse_id | UUID FK | |
| to_warehouse_id | UUID FK | |
| date | date NOT NULL | |
| status | text NOT NULL | 'draft','in_transit','completed','void' |
| notes | text | |

### `inventory_adjustments`, `inventory_adjustment_items`
Stock counts, shrinkage, damages.

`inventory_adjustments`:
| Column | Type | Notes |
|---|---|---|
| id | UUID PK | |
| company_id | UUID FK | |
| adjustment_number | text NOT NULL | |
| warehouse_id | UUID FK | |
| date | date NOT NULL | |
| reason | text NOT NULL | 'stock_count', 'damage', 'shrinkage', 'found' |
| status | text NOT NULL | 'draft','confirmed','void' |
| notes | text | |

`inventory_adjustment_items`: product_id, system_qty, actual_qty, difference, unit_cost

### `deferred_cogs_queue`
Holds COGS postings that couldn't be made at sale time because the product had no cost basis (sold before purchased). Flushed when the product is next purchased — see Doc 3 section A1.b.

| Column | Type | Notes |
|---|---|---|
| id | UUID PK | |
| company_id | UUID FK | |
| product_id | UUID FK → products | |
| invoice_item_id | UUID FK → invoice_items | The originating sale line |
| sale_invoice_id | UUID FK → invoices | For traceability |
| sale_date | date NOT NULL | Original sale date |
| warehouse_id | UUID FK → warehouses | Warehouse the sale was attributed to |
| quantity | numeric(15,3) NOT NULL | Quantity awaiting COGS |
| status | text NOT NULL DEFAULT 'pending' | CHECK IN ('pending', 'flushed', 'cancelled') |
| flushed_at | timestamptz | When the COGS was finally posted |
| flushed_journal_entry_id | UUID FK → journal_entries | The JE that finally posted COGS |
| flush_unit_cost | numeric(15,2) | The MAC used at flush time |
| created_at, updated_at | | |

INDEX (company_id, product_id, status), INDEX (sale_date)

**Visibility:** Surfaced as a "Pending COGS" report in admin so the owner can monitor backlog.

### Void columns (phase218)
`goods_receipts`, `stock_transfers` and `inventory_adjustments` have `void_reason text`, `voided_at timestamptz`, `voided_by UUID FK → profiles`, as `vendor_bills` already had. Set by `void_goods_receipt`, `void_stock_transfer`, `void_inventory_adjustment`, `void_vendor_bill` (Doc 3 F2).

---

## SECTION I — ACCOUNTING (THE GL)

### `chart_of_accounts`
The COA. Pre-seeded standard accounts + user-added.

| Column | Type | Notes |
|---|---|---|
| id | UUID PK | |
| company_id | UUID FK | |
| code | text NOT NULL | '1100', '1110', etc. |
| name | text NOT NULL | |
| name_ar | text | |
| type | text NOT NULL | CHECK IN ('asset','liability','equity','income','expense') |
| sub_type | text | 'current_asset','fixed_asset','direct_income','indirect_income', etc. |
| parent_id | UUID FK → chart_of_accounts | NULLABLE; for grouped reporting |
| is_system | bool DEFAULT false | true = pre-seeded, can't be deleted |
| is_active | bool DEFAULT true | |
| created_at, updated_at | | |

UNIQUE (company_id, code)

### `journal_entries`
Header for batched GL postings. Every business event creates one.

| Column | Type | Notes |
|---|---|---|
| id | UUID PK | |
| company_id | UUID FK | |
| entry_number | text NOT NULL | Auto-generated, e.g., 'JE-2024-001' |
| date | date NOT NULL | |
| description | text NOT NULL | |
| source_type | text NOT NULL | 'sales_invoice','customer_receipt','vendor_payment','vendor_bill','goods_receipt','inventory_cogs','inventory_adjustment','bank_transfer','expense','manual','pdc_creation','pdc_clear','pdc_bounce','opening_balance' |
| source_id | UUID | The originating doc id (invoice_id, payment_id, etc.) |
| currency | text | |
| exchange_rate | numeric(12,6) DEFAULT 1.0 | |
| total_debit | numeric(15,2) NOT NULL | In base currency |
| total_credit | numeric(15,2) NOT NULL | Must equal total_debit (DB CHECK) |
| reversed_by_id | UUID FK → journal_entries | NULLABLE; if this JE was reversed |
| reversal_of_id | UUID FK → journal_entries | NULLABLE; if this JE IS a reversal |
| created_by | UUID FK → profiles | |
| created_at | | |

INDEX (source_type, source_id), INDEX (date), CHECK (total_debit = total_credit)

### `general_ledger`
The actual debit/credit lines. **The source of truth for everything financial.**

| Column | Type | Notes |
|---|---|---|
| id | UUID PK | |
| company_id | UUID FK | |
| journal_entry_id | UUID FK → journal_entries ON DELETE RESTRICT | |
| account_id | UUID FK → chart_of_accounts | |
| account_code | text NOT NULL | Snapshot of code at post time |
| date | date NOT NULL | Same as journal_entries.date |
| debit | numeric(15,2) DEFAULT 0 | In base currency |
| credit | numeric(15,2) DEFAULT 0 | In base currency |
| description | text | |
| contact_id | UUID FK → contacts | NULLABLE; for AR/AP analytics |
| related_doc_type | text | Same as journal_entries.source_type |
| related_doc_id | UUID | |
| reversal_of_id | UUID FK → general_ledger | For reversal rows |
| created_at | | |

INDEX (account_id, date), INDEX (contact_id, account_id), INDEX (related_doc_type, related_doc_id)
CHECK (debit >= 0 AND credit >= 0 AND NOT (debit > 0 AND credit > 0))

**Every financial query in the app eventually reads from `general_ledger`. Trial balance, P&L, balance sheet, customer balance, supplier balance, bank balance, tax reports — all derived here.**

---

## SECTION J — POS (Point of Sale)

### `pos_sessions`
A counter shift. Opened by user, closed at end of day with cash reconciliation.

| Column | Type | Notes |
|---|---|---|
| id | UUID PK | |
| company_id | UUID FK | |
| session_number | text NOT NULL | |
| user_id | UUID FK → profiles | |
| warehouse_id | UUID FK | |
| opened_at | timestamptz NOT NULL | |
| opening_cash | numeric(15,2) NOT NULL | What's in the drawer at start |
| closed_at | timestamptz | |
| closing_cash_counted | numeric(15,2) | Physical count at close |
| closing_cash_expected | numeric(15,2) | Calculated from session sales + opening |
| cash_variance | numeric(15,2) | counted − expected; +ve = surplus, -ve = short |
| variance_reason | text | |
| status | text NOT NULL | 'open', 'closed' |
| total_sales_amount | numeric(15,2) | Derived; for the closing report |
| total_sales_count | int | |
| notes | text | |
| created_at, updated_at | | |

INDEX (user_id, status), INDEX (warehouse_id, opened_at)

POS sales (in `invoices` with `pos_session_id` set) link back to the session for end-of-day reconciliation.

---

## SECTION K — TEMPLATES & SETTINGS

### `print_templates`
Stores user's choice of template per document type, plus customization (logo, colors, footer).

| Column | Type | Notes |
|---|---|---|
| id | UUID PK | |
| company_id | UUID FK | |
| document_type | text NOT NULL | 'invoice', 'quote', 'order', 'bill', 'receipt', 'statement', 'pos_receipt' |
| template_name | text NOT NULL | 'Modern Dark', 'Classic', 'Bilingual Split' — matches code |
| is_default | bool DEFAULT false | One default per document_type |
| primary_color | text | Hex |
| accent_color | text | Hex |
| footer_text_en | text | |
| footer_text_ar | text | |
| show_salesperson | bool DEFAULT true | |
| show_due_date | bool DEFAULT true | |
| show_terms | bool DEFAULT true | |
| bilingual_print | bool DEFAULT false | |
| paper_size | text DEFAULT 'A4' | 'A4', '80mm', '58mm' |
| created_at, updated_at | | |

UNIQUE (company_id, document_type, template_name)

### `document_sequences`
Per-prefix counters for document numbers.

| Column | Type | Notes |
|---|---|---|
| company_id | UUID PK part | |
| prefix | text PK part | 'INV', 'PO', 'BILL', 'PMT', 'JE', 'CN', 'DN', 'GRN', 'TRF', 'ADJ', 'EXP', 'PDC' |
| current_value | bigint NOT NULL DEFAULT 1000 | |
| format | text DEFAULT 'PREFIX-{NUMBER}' | Optional pattern |
| pad_zeros | int DEFAULT 0 | e.g., 4 = INV-0001 |
| reset_yearly | bool DEFAULT false | INV-2024-0001 |

### `tax_rates`
Configurable tax rates beyond the country defaults.

| Column | Type | Notes |
|---|---|---|
| id | UUID PK | |
| company_id | UUID FK | |
| name | text NOT NULL | 'Standard VAT 5%', 'Zero Rated' |
| rate | numeric(7,2) NOT NULL | |
| tax_type | text NOT NULL | 'VAT', 'GST', 'CGST', 'SGST', 'IGST' |
| coa_output_account_id | UUID FK | When charged on sales |
| coa_input_account_id | UUID FK | When paid on purchases |
| is_active | bool DEFAULT true | |
| created_at, updated_at | | |

**Seeded for a new company** (`seed_default_tax_rates`, phase123 — rates verified 2026-11-07 against each tax authority, see `country-packs.ts`):

| Country | Rows (tax_type) |
|---|---|
| AE, OM | Standard Rate 5% (standard), Zero-rated 0% (zero_rated), Exempt (exempt) |
| SA | Standard Rate 15% · zero-rated · exempt |
| BH | Standard Rate 10% · zero-rated · exempt |
| KW, QA | **None** — no VAT law in force. No tax codes, no VAT accounts (1500 / 2200), no VAT registration; documents show no tax column or total |
| IN | GST 0% / 5% / 18% / 40% (GST 2.0, from 2025-09-22) + specials 3% (gold, silver, jewellery), 1.5% (cut & polished diamonds), 0.25% (rough diamonds) — Notification 9/2025-IT(R). Specials are selectable, never the default. No manual IGST row: the posting engine (phase122) chooses CGST + SGST or IGST from the place of supply |

Existing companies keep the rates they were created with (including any IGST row, which stays linked to 1530 / 2230); correcting those is a separate data change. A KW / QA company that already holds a non-zero rate keeps seeing tax on its documents.

---

## SECTION L — SYSTEM TABLES

### `attachments`
Files attached to any document.

| Column | Type | Notes |
|---|---|---|
| id | UUID PK | |
| company_id | UUID FK | |
| entity_type | text NOT NULL | 'invoice', 'bill', 'expense', etc. |
| entity_id | UUID NOT NULL | |
| file_name | text NOT NULL | |
| file_url | text NOT NULL | Storage path |
| file_size | bigint | |
| mime_type | text | |
| uploaded_by | UUID FK → profiles | |
| created_at | | |

### `notifications`
In-app notifications (low stock, overdue invoices, period close reminders).

| Column | Type | Notes |
|---|---|---|
| id | UUID PK | |
| company_id | UUID FK | |
| user_id | UUID FK → profiles | NULLABLE for company-wide |
| type | text NOT NULL | 'low_stock', 'overdue_invoice', 'pdc_due', 'period_close_reminder' |
| title | text NOT NULL | |
| message | text | |
| link_to | text | Internal URL |
| is_read | bool DEFAULT false | |
| created_at | | |

---

## SECTION M — STOCKBOLT GLOBAL v1 (migrations global01–global04)

Added for the approved nine-phase Global architecture. All additive: no
existing column, row or permission changes meaning. A company with no
`company_configurations` row is a legacy company and keeps every module.

### `company_configurations` (global01, Phases 1 and 5)
One row per company: business activities and enabled modules. Written only
through `save_company_configuration()` (own company, `settings.write`);
clients have SELECT only.

| Column | Type | Notes |
|---|---|---|
| company_id | UUID PK FK → companies | ON DELETE CASCADE |
| taxonomy_version | text NOT NULL | e.g. 'global-v1.0' |
| activity_keys | text[] NOT NULL | 1–10 keys; CHECK |
| primary_activity_key | text NOT NULL | must be one of activity_keys |
| enabled_modules | text[] NOT NULL | must contain accounting, contacts, banking |
| configured_by | UUID FK → auth.users | |
| created_at / updated_at | timestamptz | |

### `branches` (global03, Phase 6)
Company locations. Exactly one default (Head Office, code HQ) per company,
created by a trigger with the company; it cannot be deleted, deactivated or
un-defaulted. Writes need `settings.write`.

| Column | Type | Notes |
|---|---|---|
| id | UUID PK | |
| company_id | UUID FK | UNIQUE (company_id, code); UNIQUE (company_id, id) |
| code | text NOT NULL | `^[A-Z0-9][A-Z0-9_-]{0,19}$` |
| name / name_ar | text | name required |
| address | text | |
| is_default | bool | one per company (partial unique index) |
| is_active | bool | the default is always active |
| created_at / updated_at | timestamptz | |

`warehouses.branch_id` (UUID NOT NULL) — FK (company_id, branch_id) →
branches(company_id, id), so a warehouse can only belong to a branch of its
own company. A warehouse inserted without a branch goes to the default.

### `profile_branches` (global03, Phase 6)
Which branches a user is assigned to (several allowed). **Recorded only in
v1: assignments do not restrict access**; every user keeps company-wide
access until branch restriction ships with server-side enforcement.
Writes need `users.manage`.

| Column | Type | Notes |
|---|---|---|
| company_id | UUID | FK (company_id, branch_id) → branches |
| profile_id | UUID FK → profiles | ON DELETE CASCADE; PK (profile_id, branch_id) |
| branch_id | UUID | |
| created_at | timestamptz | |

### `setup_drafts` (global04, Phase 7)
Per-user wizard drafts for save and resume. **Deliberate exception to "every
table has company_id"**: a new-company draft exists before the company. Each
row is visible only to its user; `company_id` (optional) may only be the
user's own company. Never read by posting, reports or permissions.

| Column | Type | Notes |
|---|---|---|
| user_id | UUID FK → auth.users | PK (user_id, kind) |
| kind | text | 'onboarding' / 'configuration' |
| company_id | UUID FK → companies | NULL until the company exists |
| step | text NOT NULL | wizard step key |
| payload | jsonb NOT NULL | object, ≤ 64 KB |
| created_at / updated_at | timestamptz | |

### Guard: company financial settings (global02, Phase 3)
`currency`, `base_currency`, `fiscal_year_start`, `costing_method` and
`country_code` on `companies` cannot change once the company has any journal
entry or stock movement (trigger `companies_guard_financial_settings`).

---

## Row Level Security (Cloud Mode Only)

Every table gets a single RLS policy:

```sql
CREATE POLICY tenant_isolation ON <table_name>
  USING (company_id = (SELECT company_id FROM profiles WHERE id = auth.uid()));
```

This means: **a logged-in user can only see/touch rows where `company_id` matches their profile's company.** No code needs to filter by company. Postgres does it automatically. Cross-tenant leak becomes impossible at the database level.

In self-hosted (single-tenant) mode, RLS is disabled (only one company exists, so it's irrelevant).

---

## Foreign Key Discipline Summary

| Pattern | Used For |
|---|---|
| `ON DELETE CASCADE` | Child tables of a header (e.g., `invoice_items` when invoice deleted). |
| `ON DELETE RESTRICT` | Master data referenced by transactions (can't delete a customer with invoices). |
| `ON DELETE SET NULL` | Optional links (e.g., `salesperson_id` if user deactivated). |

**No financial data is ever truly deleted.** Documents go to `status='void'`, journal entries get reversed, stock ledger reversals are mirrored — but rows persist.

---

## Total Table Count: 48

By section:
- Core/Tenancy: 3
- Master Data: 13
- Contacts: 1
- Sales: 8 (quotes, orders, invoices, credit notes, returns + their item tables)
- Purchases: 6 (POs, GRNs, bills, debit notes + their item tables)
- Payments: 3
- Banking: 4
- Inventory Movement: 6 (stock_ledger, stock_transfers + items, inventory_adjustments + items, deferred_cogs_queue)
- Accounting: 3
- POS: 1
- Templates/Settings: 3
- System: 2

This covers every screen and every transaction in the Module Map.

---

## What This Schema Solves From Your Last Build

| Last Build's Problem | This Schema's Fix |
|---|---|
| 14 tables in schema, 30+ used in code | 47 tables, every one matches a code path |
| `company_id` was company name (text) | `company_id` is always UUID with FK constraint |
| camelCase vs snake_case schism | snake_case enforced everywhere |
| Cached `paid_amount` on invoices drifted | No cached aggregates — always derived from GL |
| `stock_quantity` on products drifted | No cached stock — always derived from `stock_ledger` per warehouse |
| `JSONB items` arrays were unfilterable | Proper relational item tables with FKs |
| RLS declared but never used | RLS is the multi-tenancy enforcement, day one |
| Mock localStorage masked schema bugs | Postgres-only, schema enforced from day one |
| Missing audit trail | Every JE batched + audit_logs table for everything |
| No reversal pattern | `reversal_of_id` on GL + stock_ledger; immutable history |

---

## Next Steps

This is Document 2. Once you approve it (or flag changes), I'll write:

- **Document 3 — Accounting Rulebook:** every transaction type and its exact journal entry. The thing that broke last time. We'll lock it down completely.
- **Document 4 — Reports Spec:** every report and its formula.
- **Document 5 — Build Phases:** phased rollout with done-criteria.
- **Document 6 — AGENTS.md for Claude Code:** the locked-in rules so Claude Code never drifts mid-build.

Read this schema carefully. Flag:
- Missing tables
- Missing fields (especially auto-parts-specific things you've encountered in real Pro Parts work)
- Field types that look wrong
- Anything you don't understand and want explained

### Branch scope (global06, Global Phase 6)
RESTRICTIVE RLS policy `branch_scope` (reads and writes) on: invoices, credit_notes, debit_notes, goods_receipts, inventory_adjustments, pos_sessions, purchase_orders, purchase_returns, sales_orders, sales_returns, stock_ledger, product_serials, deferred_cogs_queue, warehouses, stock_transfers (either side), and the line tables of those documents plus e_invoice_documents (via their parent). `branch_scope_read` (SELECT) on general_ledger and journal_entries, waived for the posting role `ledger_writer`. A document with no warehouse belongs to Head Office. Company-wide by design: contacts, products, payments, expenses, bank, **vendor bills** (B3). Helpers: `_branch_restricted()`, `_branch_allows_warehouse(uuid)`, `_branch_require_unrestricted()` (called by close/reopen_fiscal_year, get_bank_recon, get_daily_cash_report, get_project_profitability, save_bank_reconciliation).


### Fixed asset purchase (phase126)
`fixed_asset_purchases` — one row per purchase made from New Asset. Columns: `id`, `company_id`, `payment_type` (credit | cash | bank), `doc_type` (vendor_bill | expense, must match the payment type), `doc_id` (the carrying document, unique per type), `status` (draft | posted), `asset_specs` jsonb (per-line register details while in draft: sort_order, name, asset_tag, category, in_service_date, salvage_value, useful_life_months, method, wdv_rate, accum_dep_account_code, expense_account_code), `notes`, `created_by`, `created_at`, `updated_at`. RLS like `fixed_assets` (read: company; write: company + `accounting.write`).
`fixed_assets.purchase_id` — nullable FK to `fixed_asset_purchases` (ON DELETE RESTRICT); set on rows created by posting a purchase.
Triggers (phase137): `vendor_bills` / `expenses` `*_asset_purchase_guard` (status change) and `*_asset_purchase_guard_del` (delete) refuse a document that carries a purchase unless the transaction-local setting `stockbolt.asset_purchase_doc` equals its id (set only by `post_` / `reopen_fixed_asset_purchase`); `debit_notes` / `debit_note_items` `*_asset_purchase_guard` refuse a link to such a bill.

### Approvals — manual journal entries (phase150)
Adds `journal_entry`. A manual journal posts on save (no draft), so one that needs approval waits inside its request: `approval_requests.confirm_args = {data: <post_journal_entry payload>, dates: [...], reverse_je_id?}`, doc_id chosen by the screen. `submit_for_approval` validates it with a rolled-back dry run of post_journal_entry (balance, accounts, period lock); `approve_request` reverses the corrected journal (if any) and posts once per date via `_approval_post_journal`, storing `posted_ids` in confirm_args. Amount = total debit × exchange rate of one entry; permission accounting.write. Trigger `journal_entries_approval_guard`: refuses a new manual, non-reversal journal whose amount needs approval (unless the approval is posting it, txn flag `stockbolt.approval_journal`); reversing an approved journal is admin-only (admin_void step). `pending_journal(doc_id)` returns a pending / decided journal (lines, account and party names, posted entries) for its review page; `_approval_doc` / `doc_approval_state` also find a request by a posted journal's id. Other journals (documents, depreciation, year-end, opening balances) are never routed.

### Approvals — stock transfers (phase149)
Adds `stock_transfer` (approve = confirm_stock_transfer, which completes the transfer; needs phase148). Amount = quantity × the company's latest moving-average cost per product (line unit_cost only as a fallback); permission inventory.write; confirmed states in_transit / completed. Guards on stock_transfers and stock_transfer_items (27 guarded tables). `doc_approval_state` now also returns `amount_base` and `needs` for a saved document, so a screen that can't value the document itself (transfers at MAC) shows Confirm or Submit exactly as the guard will decide.

### Approvals — inventory, banking, assets, payroll (phase147)
Adds `inventory_adjustment` (confirm_inventory_adjustment; amount = Σ |difference| × unit_cost), `bank_transfer` (confirm_bank_transfer), `fixed_asset_purchase` (post_fixed_asset_purchase; amount = its bill / expense; confirmed state 'posted') and `payroll_run` (confirm_payroll_run; amount = total_net; states confirmed/paid; payroll.write, so approvers are admins). Guards on inventory_adjustments, bank_transfers, fixed_asset_purchases, payroll_runs, inventory_adjustment_items, payroll_run_items (25 guarded tables). The bill / expense posted by an asset purchase is not routed again: both guards step aside while `stockbolt.asset_purchase_doc` (phase137) names it. Not covered: manual journal entries (post immediately, no draft), stock transfers (confirm_stock_transfer sets 'confirmed', which stock_transfers_status_check rejects — existing defect), opening balances, POS.

### Approvals — sales (phase146)
Adds `sales_quote` (approve = mark sent; a quote that needs approval can't be invoiced before it), `invoice` (confirm_invoice), `credit_note` (confirm_credit_note), `customer_receipt` (confirm_payment / confirm_pdc_payment with cheque details in confirm_args), `customer_refund` and `customer_credit_refund` to both doc-type CHECKs. Guard triggers on sales_quotes, invoices, credit_notes and sales_quote_items, invoice_items, credit_note_items (19 guarded tables in all). Invoices with pos_session_id (counter sales) and opening balances are never routed. An approved quote can still be invoiced by staff (status and invoiced_amount move on); content changes to an approved quote, PO or confirmed invoice (edit_invoice edits in place) are admin-only. A payment's possible approval types now come from its direction, classification and contact type (a "both" contact keeps every candidate).

### Approvals (phase145, batch 1: purchasing)
`approval_rules(company_id, doc_type, enabled, min_amount)` — a document type needs approval from `min_amount` (base currency, 0 = always); every rule starts off. `approval_authorities(company_id, employee_id, doc_type | '*', max_amount NULL = no limit)` — who may approve; a row for the specific type wins over '*'. Turning the first rule on seeds '*' / no limit for the top person and every manager with a login. `approval_requests(doc_type, doc_id, doc_number, amount_base, currency, amount_doc, status pending|approved|rejected|cancelled, submitted_by_user/_employee, assignee_employee_id, confirm_args jsonb, note, decided_by_user, decided_at)` — one pending request per document. `approval_steps` — append-only history (submitted, passed_on, approved, override, forwarded, rejected, cancelled, admin_reopen, admin_void). All four tables: RLS on, no client grants; read and written only through SECURITY DEFINER functions (`approval_config`, `save_approval_rule`, `set_approval_authority`, `remove_approval_authority`, `list_approvers`, `submit_for_approval`, `approve_request`, `reject_request`, `forward_request`, `cancel_approval_request`, `doc_approval_state`, `doc_approval_steps`, `list_approval_requests`). Triggers `<table>_approval_guard` on purchase_orders, goods_receipts, vendor_bills, debit_notes, expenses, payments and their line tables: refuse a direct draft→confirmed change when a rule applies, freeze a document while its request is pending, and allow void / reopen of an approved, confirmed document only to admins (logged as admin_void / admin_reopen). The final approval calls the document's existing confirm function (no posting function edited) inside the same transaction, under the transaction-local flag `stockbolt.approval_doc`. Batch 1 types: purchase_order (approve = mark sent), goods_receipt, vendor_bill, debit_note, expense, vendor_payment (incl. post-dated cheques via confirm_args), vendor_refund, vendor_credit_refund. Opening-balance documents and POS never need approval.

### Applied migrations (phase214)
`applied_migrations` — which migrations this database has. Platform table, so no `company_id` (Rule 4 exception, like `legal_settings`): `version text PK` (the file's number), `name text`, `applied_at timestamptz`, `note text`. RLS on, no policy, no grants: no app user or API key can read it. Every migration from phase214 on ends with `SELECT public.record_migration('<version>', '<name>');` before its COMMIT (checked by `tests/unit/applied-migrations.test.ts`). phase205–213 were recorded after their marker was found; everything older has one baseline row marked "not checked one by one".

### Access tidy (phase215)
`gl_active` and `stock_active`: no grant for `anon` (they returned no rows; the grant came back when the views were re-created). `employee_documents`: restrictive UPDATE policy `employee_documents_change` (`_hr_write()`), next to the existing add and remove rules.

### Team hierarchy (phase144)
`employees.reports_to_id uuid` (FK employees, ON DELETE RESTRICT) — the manager; NULL only for the company's top person (one per company, deferred constraint trigger `employees_single_top`). Trigger `employees_b_hierarchy` refuses self-reporting, loops and cross-company managers, and gives a new employee without a manager the top person. Deleting a manager moves their team up one level; the top person can't be deleted while anyone reports to them. `employees.user_id uuid` (FK profiles, ON DELETE SET NULL, unique) — the login this employee signs in with, same company. `employees.include_in_payroll boolean NOT NULL DEFAULT true` — false keeps the person out of new payroll runs (the auto-created owner). `companies.employee_code_prefix text DEFAULT 'EMP-'`, `employee_code_digits int DEFAULT 4`, `employee_code_start bigint DEFAULT 1` (CHECK `companies_employee_code_format_check`) — format of NEW codes, generated by `_next_employee_code` and by trigger `employees_a_code_default` when a code is blank. Backfill: each company's earliest admin became the top employee (new record "Owner / CEO", outside payroll, when no employee had their email); everyone else reports to them. New companies: trigger `profiles_team_owner` does the same for the first admin. Functions (SECURITY DEFINER): `list_team(include_inactive)` (any member; code/name/title/department/manager only, login details for users.manage), `next_employee_code()`, and users.manage-only `set_employee_manager`, `set_team_top`, `update_employee_position`, `link_employee_user`.

### Currency display (phase143)
`companies.currency_display text` — nullable, CHECK `NULL | 'code' | 'symbol'`. NULL or `code` = amounts labelled with the ISO code (AED 1,234.00, the long-standing default); `symbol` = the currency symbol, chosen by the screen language: English screens show the official UAE dirham sign (one-glyph font `SB Currency`, U+E000 private use) and Latin Gulf forms (SR, QR, KD, BD, RO, JD); Arabic screens keep د.إ, ر.س, ر.ق…; ₹, $, CA$, € are the same in both. Presentation only: no posting, tax, rounding or exchange-rate logic reads it. The label always comes from the amount's own currency (document / bank account), never the base currency by default. Written through the existing companies RLS (`tenant_isolation` + restrictive `rbac_w_upd_companies` = `settings.write`); no new policy or function. E-invoice XML, WPS files, Excel exports and currency pickers keep ISO codes.

### Platform-owner insights (phase141)
Read-only SECURITY DEFINER functions, each gated by `_admin_gate()` (signed in AND in `platform_admins`), EXECUTE revoked from `anon`: `admin_overview(p_days)` (KPIs, daily sign-up series, nested funnel, countries, business types, plan mix), `admin_list_users(search, filter, limit, offset)`, `admin_list_companies(search, filter, country, limit, offset)`, `admin_company_detail(uuid)`, `admin_recent_signups(since)` (bell alert, max 30 days back). Helper view `_admin_accounts` (auth.users + profiles, no anonymous/deleted) is revoked from every client role.

### Invite links (phase140)
`company_invites.token` (phase22) is the secret in the shared link `/invite/<token>`. `get_invite_preview(p_token uuid)` — SECURITY DEFINER, STABLE, executable by `anon` and `authenticated` — returns `{company_name, role_key, role_name, email}` for a **pending** invite with that token, else NULL. Read-only; joining still goes through `accept_invite()` (signed-in email must match).

### Document activity (phase138)
`created_by uuid` (nullable, no FK) on `sales_quotes`, `invoices`, `payments`, `credit_notes`, `purchase_orders`, `goods_receipts`, `vendor_bills`, `debit_notes`, `expenses` (`journal_entries` already had it). Trigger `<table>_created_by` sets it to `auth.uid()` on INSERT and keeps it unchanged on UPDATE; rows created before phase138 stay NULL. Triggers `sales_quotes_status_log` / `purchase_orders_status_log` write one `audit_logs` row per status change (`action 'update'`, `entity_type 'sales_quote' | 'purchase_order'`, `old_data`/`new_data` = `{"status": …}`). Read by the per-document Activity panel only; no money or stock logic reads them.
Functions (SECURITY INVOKER): `post_fixed_asset_purchase(uuid)`, `reopen_fixed_asset_purchase(uuid)`, `delete_fixed_asset_purchase_draft(uuid)`. Posting rules: Doc 3 B4a.

### Employee 360 (phase163)
New nullable columns on `employees`: `photo_path` (path in the private `employee-files` bucket), `branch_id` (→ branches, ON DELETE SET NULL), `warehouse_id` (→ warehouses, ON DELETE SET NULL), `employment_type` (`full_time | part_time | contract | intern`), `nationality`, `date_of_birth`, `emergency_contact_name`, `emergency_contact_phone`, `emirates_id_expiry`, `passport_expiry`, `visa_no`, `visa_expiry`, `labour_card_no`, `labour_card_expiry`, `pay_method` (`wps | bank | cash | cheque`). Trigger `employees_c_place_same_company` refuses a branch or warehouse of another company. Existing rows keep every value; the new columns start NULL. Nothing posts or reports from them; payroll runs still copy only the salary structure.
`employee_documents`: `id`, `company_id`, `employee_id` (→ employees, CASCADE), `doc_type` (`emirates_id | passport | visa | labour_card | contract | other`), `file_name`, `storage_path` (unique, must start `<company_id>/<employee_id>/`), `mime_type` (PNG, JPEG, WebP, PDF), `file_size` (≤ 5 MB), `uploaded_by` (default `auth.uid()`), `created_at`. No UPDATE. RLS: `tenant_isolation` plus restrictive `payroll.read` to read and `payroll.write` to add or remove — the same rights as `employees`. The generic `attachments` table is not used because any company user can read it.
Storage: private bucket `employee-files` (5 MB; PNG, JPEG, WebP, PDF), signed links only. Policies `employee_files_select | _insert | _delete` call `employee_file_ok(name, write)`: path `<company>/<employee>/<file>`, company = the caller's, employee in that company, `payroll.read` to read and `payroll.write` to add or remove. No UPDATE policy.

### HR foundations (phase164, HRMS H1)
New nullable columns on `employees`: `gender` (`male | female`), `marital_status` (`single | married | divorced | widowed`), `address`, `probation_end`, `confirmation_date`, `contract_start`, `contract_end` (end ≥ start). `employment_type` now also allows `permanent | probation | temporary` (existing values kept).
`employee_events` (append-only history): `id`, `company_id`, `employee_id` (→ employees, CASCADE), `event_type` (`baseline | joined | branch | department | warehouse | designation | manager | employment_type | status | salary | probation | contract`), `effective_date` (default today; `joined` uses the joining date), `old_value`, `new_value` (jsonb), `by_user`, `created_at`. Written only by the AFTER trigger `employees_z_history` (SECURITY DEFINER); the app may SELECT (payroll.read) but never write. One `baseline` row was added per employee existing when phase164 ran.
The same trigger writes `audit_logs` (`entity_type 'employee'`): `create` on insert; `update` with old/new salary, bank fields and `is_active` when any of them changes. Manager changes stay audited by the Team functions (phase144).
`import_employees(p_rows jsonb)` (SECURITY INVOKER, needs payroll.write, max 2000 rows): checks every row (name, duplicate or used code, branch/warehouse by name or code, type, gender, date format, amounts, manager code) and returns `{ok:false, errors:[{row, field, message}]}` without saving, or inserts all rows and sets managers last (`{ok:true, imported}`). Any failure in the insert pass rolls back everything.

### Leave engine (phase165, HRMS H2)
Configuration (read `payroll.read`, write `payroll.write`): `hr_settings` (one row per company: `weekend_days` smallint[] 0=Sunday, default by country when no row — IN {0}, SA/KW/BH/OM/QA {5,6}, others {0,6}; `leave_year_start_month`; `approval_chain` ⊆ manager, branch_manager, hr; `escalate_after_days`), `holidays` (company-wide when `branch_id` is NULL), `leave_types` (code, pay_kind paid/unpaid/partly_paid, needs_balance, requires_document, allow_half_day, max_days_per_request, gender_only), `leave_policies` (scope country/branch/employment_type/department — most specific active wins; accrual annual/monthly/none; entitlement_days; service_bands; min_service_months; probation_allowed; carry_forward_max (NULL = unlimited) and carry_forward_expiry_months; max_balance; negative balance; count_weekends/holidays; pay_bands for payroll; document_after_days; needs_verification + source_note). `branches.manager_employee_id` is the branch approver.
`leave_requests` (dates, half_day none/first/second, server-computed `days`, status pending/approved/rejected/returned/cancelled, `chain` jsonb of steps with optional delegate) and `leave_request_steps` (append-only actions). `employee_documents.leave_request_id` links a supporting document; doc types now include `medical` and `leave`.
`leave_ledger` (append-only; **balances are never stored**): opening, accrual, adjustment, taken (≤0), reversal (≥0), expiry (≤0), encashment (≤0). Unique per (employee, type, kind, period) for accruals and expiries, and per (request, kind) so a request is deducted and reversed at most once. Balance = sum of rows dated up to the day plus every taken/reversal/encashment row whatever its date (booked leave counts at once).
Requests, steps and the ledger are read-only for the app; all writes go through SECURITY DEFINER functions with the Finding E guard: `submit_leave` (HR or the employee themself), `act_on_leave` (approve / reject / return / delegate; the current approver or delegate, HR at any step; no self-approval for non-HR; final approval needs the document when required and posts one `taken` row), `resubmit_leave`, `cancel_leave` (approved leave: HR only, with a reason; posts one `reversal`), `record_leave` (HR, approved at once), `adjust_leave_balance` (HR: opening, adjustment, encashment; reason required), `leave_balance`, `leave_count_days`, `leave_inbox`, `my_leave`, `leave_calendar`, `install_leave_template('basic' | 'ae_mainland')` (UAE policies inserted inactive and `needs_verification`). Leave posts nothing to the general ledger (payroll use is phase H3).

### Leave screens support (phase166, HRMS H2)
`my_hr_context()` (SECURITY DEFINER, signed-in users): the caller's `employee_id` and name, `is_manager` (has active direct reports or is a branch approver), `is_hr` (payroll.write), `pending_approvals` (requests waiting at the caller's step; all pending for HR) and `weekend_days`. Drives the Leave menu and its badge.
`my_leave()` now also returns, per leave type, `code`, `leave_type_ar`, `allow_half_day`, `requires_document`, `pay_kind`, `max_days_per_request`, and `leave_type_id` per request (employees cannot read `leave_types`).
Employees may attach a supporting document to their **own** pending or returned leave request: `_leave_doc_ok(employee, request, doc_type, path)` (SECURITY DEFINER; yes only for the caller's own record, type medical/leave, file name `leave-…`). `employee_documents_add` = payroll.write as in phase163, OR that check. `employee_file_ok` is now SECURITY DEFINER (it reads `employees`); payroll users unchanged, employees only their own `leave-` files.
`install_leave_template` sets `carry_forward_max = 0` for UAE sick and study leave (yearly allowances that lapse).

### Payroll builder (phase167, HRMS H3 part 1)
`hr_settings` gains `pay_day_basis` (`thirty` default | `calendar` | `working`), `unpaid_base` (`gross` default | `basic`) and `gratuity_rule` (`uae` | `india` | `none`; NULL = by country, used from phase168).
`salary_components` (company earnings/deductions: code, name, kind `earning|deduction`, calc `fixed|percent_basic`, prorate). `employee_salary` (salary history: employee, `effective_from` unique per employee, basic + 3 allowances, `components` [{component_id, amount}], note). Any change of salary on `employees` writes a history row from today (trigger `employees_y_salary_history`); `set_employee_salary()` records a salary from a chosen date (not into a confirmed payroll month) and keeps the employee record on the salary in force today. One starting row per existing employee was added. Read: payroll.read; writes only through these functions.
`payroll_run_items` gains `branch_id` (the employee's branch when the run was built) and `calc` (basis, paid days, daily rate, unpaid and partly-paid days and amounts). `payroll_line_components` holds component lines per run line.
`build_payroll_run(run)` (payroll.write, draft runs only) rebuilds a run's lines: salary in force on each day of the month (a raise mid-month splits the month's share by days), part months for joiners and people deactivated in the month, approved unpaid leave × daily rate, partly-paid leave by the policy pay bands counted over the leave year, components (earnings added to other allowance, deductions to deductions). Overtime, bonus, loan repayment and notes typed by HR are kept. Posting is unchanged: confirm/pay/void still post Doc 3 P1/P2 from the line totals.

### Loans, gratuity rule, leave salary link (phase168, HRMS H3 part 2)
`journal_entries.source_type` also allows `employee_loan` (Doc 3 P5); `tg_payroll_period_lock` covers it. `employee_loans` gains `kind` (`loan | advance`), `bank_account_id`, status `void`; trigger `employee_loans_lock` lets a posted loan change only its instalment and notes from the app. `balance` is no longer maintained (it keeps the amount given): the amount owed is `employee_loan_balance(employee)` = loans given (active/settled) − loan repayments in confirmed or paid runs. `give_employee_loan` (Dr 1450 / Cr bank) and `void_employee_loan` (reversal, only before any recovery) run as `ledger_writer` and check payroll.write. `build_payroll_run` proposes each month's instalment (`_loan_due`: lesser of the instalments and what is owed) unless HR typed one.
`confirm_payroll_run` accrues gratuity by `hr_settings.gratuity_rule` (NULL = `uae` for AE companies, `none` otherwise): `uae` is the formula used until phase168, `india` = basic × 15/26 ÷ 12 a month, `none` = no accrual. Posted runs are unchanged.

### HR role without salary (phase169, HRMS H3.9)
New permissions `hr.read` / `hr.write` (grantable; unlike `payroll.*` they are not admin-only) and a system role `hr` (HR officer: hr.read + hr.write). Helpers `_hr_read()` / `_hr_write()` = payroll.X OR hr.X. The `employees` table stays payroll-only; HR reads through `hr_employees(id?, include_inactive)` (the employees row with basic, allowances, bank name, IBAN, routing code, pay method and MOL id set to NULL) and writes through `hr_save_employee(id, fields)` (a fixed list of non-pay fields; pay, bank, login, manager and work roles are ignored). `employee_history(id)` returns the employment history; without payroll.read, salary events are left out and salary figures removed. Leave tables and functions, employee documents and files, `my_hr_context` and `import_employees` accept payroll OR HR; `import_employees` runs with its own rights and drops salary columns unless the caller has payroll.write. Trigger `hr_settings_pay_guard`: the pay rules in `hr_settings` change only with payroll.write. Leave salary payouts, runs, loans, payslips and salary history stay payroll-only.
Trigger `leave_salary_payments_ledger`: paying leave salary records an `encashment` in the annual-leave ledger for the days not already approved as annual leave in the same dates (period `LS-<id>`); voiding a paid one adds them back (`LSV-<id>`).

### Exit clearance and company property (phase223, 2026-12-16)
`employee_assets` — company property an employee holds: `company_id`, `employee_id`, optional `fixed_asset_id`, `kind` (`laptop | phone | sim | vehicle | keys | access_card | tools | uniform | other`), `name`, `serial_no`, `issued_on`, `note`, `status` (`issued | returned | damaged | lost | handed_over`), `closed_on`, `closed_by`, `close_note`, `charge_amount` (only for damaged or lost), `from_asset_id` (the colleague's row it was handed over from). RLS: tenant isolation plus `_hr_read()` to read; no direct writes, only through `save_employee_asset`, `set_employee_asset_status` and `delete_employee_asset` (hr.write or payroll.write). The charge is information; it is deducted in the final payroll run (Doc 3 P4).

`employee_exits.checklist` (jsonb) now holds, per item key, `at`, `by`, `state` (`done | not_needed`) and `note`. The items come from `_exit_items(country)`: the same clearance sign-offs everywhere, and leaving documents by country (`set_exit_item` writes them, also after the settlement). `exit_workspace(exit)` returns the items, leave left, unpaid leave days, the pay-by date (`_exit_pay_days`: AE 14 days; SA 7, or 14 after a resignation; IN 2) and the warnings from `_exit_warnings`, the one list the screen and `settle_exit` share. `settle_exit` gains `p_loan_deduct` and `p_accept`; calls without them behave as before, so older Android copies keep working. The accepted warnings are stored in `employee_exits.settlement.warnings`. Money warnings are returned only to payroll users.

### End of service by country (phase180, country audit B2)
`hr_settings.gratuity_rule` also allows `saudi` and `qatar`; NULL = by country (AE `uae`, SA `saudi`, QA `qatar`, others `none` — India stays `none` unless chosen). `hr_settings.gratuity_params` (jsonb, NULL) holds only the company's changes to the rule's standard figures (`_gratuity_default_params(rule)`): `days_first`, `first_years`, `days_after`, `month_days`, `min_years`, `contract_min_years`, `cap_months`, `cap_amount`, `wage_basis` (basic | basic_housing | gross), `exclude_unpaid`, `part_year` (prorata | over_half), `resignation` ([{under, share}]). `_gratuity_params(company)` merges them (unknown keys ignored). One calculation reads them: `_gratuity_accrual` (monthly, in `confirm_payroll_run`) and `_gratuity_due(company, employee, as_of, leaving_reason)` (the employee list, `gratuity_entitlement(employee, as_of, leaving_reason)` and `settle_gratuity`). `gratuity_rule_defaults(rule)` returns a rule's standard figures for Payroll settings.

`payroll_gratuity_accruals` (company_id, run_id, employee_id, amount; unique run + employee; RLS: payroll.read reads, written only by `confirm_payroll_run`): the gratuity each confirmed run set aside for each employee. Runs confirmed before phase180 were filled once by splitting each run's posted `total_gratuity` in proportion to the formula, so every run's rows add up to what it posted. The provision per employee = these rows (confirmed/paid runs) − net 2360 of the employee's `gratuity_settlement` entries.

`employees.leaving_reason` (resignation | termination | contract_end | retirement | death | other), set by the final settlement. `settle_gratuity` gains `p_leaving_reason` and `p_release` (default false = as before); with release, the difference between the provision and the amount paid is posted to 6100 (Doc 3 P4).
