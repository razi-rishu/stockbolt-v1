# E1 — UAE e-invoice field map (PINT AE) and the data StockBolt is missing

**Created:** 2026-12-04 · Built the same day (phase172, local staging; production SQL not applied yet). Step E1 of the UAE e-invoicing plan (E1 data → E2 edit lock + credit notes → E3 provider connector → E4 receiving → E5 settings/compliance → E6 real ASP).

## Sources and how sure we are

| Source | Read? |
|---|---|
| OpenPeppol **PINT AE Billing 1.0.4** — invoice semantic model, business rules, code lists; credit note semantic model (docs.peppol.eu/poac/ae/pint-ae/) | Yes, mostly verbatim. The line-level part of the invoice model and the credit-note tail came from a summary, marked *(summary)* below |
| MoF **UAE Electronic Invoice Mandatory Fields V1.0, 23 Feb 2026** (the legal 51-field list) | **No** — mof.gov.ae refused automated download (404/403). Must be checked by hand before E1 is built |
| MoF Electronic Invoicing Guidelines V1.0 | **No** (403) |

PINT AE is what an Accredited Service Provider (ASP) validates against, so it is the right technical base. The MoF list can add legal "must" rules on top (for example AED amounts on foreign-currency invoices). Everything marked **verify** must be confirmed against the MoF PDF or the chosen ASP's validator.

## 1. Field map — tax invoice (PINT AE mandatory terms)

Status: ✅ we have it · 🟡 we can derive it, formatter work only · ❌ new data needed.

### Invoice header
| Term | Meaning | StockBolt source | Status |
|---|---|---|---|
| IBT-001 | Invoice number | `invoices.invoice_number` | ✅ |
| BTAE-07 | Globally unique id | `invoices.id` (uuid) | 🟡 |
| IBT-002 | Issue date | `invoices.date` | ✅ |
| IBT-003 | Type code: **380** tax invoice, **480** out of scope of tax (no tax details, no tax registration) | from `companies.is_tax_registered` | 🟡 |
| BTAE-02 | Transaction type, 8 flags (see §3) | export flag only (`invoices.is_export`) | ❌ |
| IBT-005 | Currency | `invoices.currency` | ✅ |
| IBT-023 / 024 | Business process / specification id | constants (already in `pint-ae.ts`) | ✅ |
| IBT-009 | Payment due date (optional) | `invoices.due_date` | 🟡 |

### Seller
| Term | Meaning | StockBolt source | Status |
|---|---|---|---|
| IBT-027 | Seller name | `companies.legal_name` / `name` | ✅ |
| IBT-034 + 034-1 | Seller electronic (Peppol) address + scheme **0235** = "UAE Tax Identification Number (TIN)" | none | ❌ |
| IBT-031 | Seller TRN | `companies.tax_id` | ✅ |
| IBT-035, 037, 040 | Address line 1, city, country | `companies.address`, `city`, `country_code` | ✅ |
| IBT-039 | Country subdivision (emirate) | `companies.state` is free text, empty for UAE companies | ❌ |
| IBT-030 / BTAE-15 / BTAE-12 | Legal registration id, its type, issuing authority (trade licence) — optional unless no TRN | `registration_number`, `registration_authority` exist; type code unknown | 🟡 **verify** |

### Buyer
| Term | Meaning | StockBolt source | Status |
|---|---|---|---|
| IBT-044 | Buyer name | `contacts.name` | ✅ |
| IBT-049 + 049-1 | Buyer Peppol address + scheme 0235 | none | ❌ |
| IBT-048 | Buyer TRN | `contacts.tax_id` | ✅ |
| IBT-050, 052, 055 | Address line 1, city, country | `address_street`, `address_city`, `country_code` | ✅ (often blank — needs entry checks) |
| IBT-054 | Emirate | `address_state` free text | ❌ |

### Totals and VAT breakdown
| Term | Meaning | Source | Status |
|---|---|---|---|
| IBT-106/109/110/112/115 | Line total, total without tax, tax, total with tax, amount due | posted invoice totals | ✅ |
| IBT-116/117 | Taxable and tax amount per category | sum of lines (already in formatter) | ✅ |
| IBT-118 | VAT category: **S** standard, **Z** zero, **E** exempt, **O** out of scope, **AE** reverse charge (+ one "standard rate additional VAT" code — **verify**) | `invoice_items.tax_treatment` (standard / zero_rated / exempt / reverse_charge / export / out_of_scope) | 🟡 map export → Z |
| IBT-120/121 | Exemption reason (AE-Exempt: DL8.46.1 financial services, .2 residential, .3 bare land, .4 local passenger transport) — needed when category is E | none | ❌ (rare for parts traders) |
| IBT-006 / IBT-111 / BTAE-20 | Tax currency AED + tax total in AED + total in AED, when the invoice currency is not AED | `exchange_rate` | 🟡 **verify** (MoF reportedly mandatory; note foreign-currency posting is still base-currency only) |

### Lines
| Term | Meaning | Source | Status |
|---|---|---|---|
| IBT-126 | Line id | sort order | ✅ |
| IBT-129 / 130 | Quantity + UN/ECE unit code | `quantity`, `src/lib/einvoice/unit-codes.ts` | ✅ |
| IBT-131 | Line net amount | `line_subtotal` | ✅ |
| IBT-146 / 148 / 149 | Net price, gross price, base quantity | `unit_price`, discount | 🟡 |
| IBT-153 / 154 | Item name and description (both 1..1) | product name, line `description` | 🟡 fall back to name |
| IBT-151 | Line VAT category | line `tax_treatment` | ✅ |
| BTAE-13 | Item type G / S / B (optional) | `products.type` | 🟡 |
| BTAE-10 / 08 | Line amount and line VAT in AED *(summary — cardinality unconfirmed)* | `exchange_rate` | 🟡 **verify** |

## 2. Credit note (PINT AE credit note model)
Same mandatory set as the invoice, plus:
| Term | Meaning | StockBolt | Status |
|---|---|---|---|
| IBT-003 | Credit note type code (value not read; UNTDID 381 expected — **verify**) | constant | 🟡 |
| **BTAE-03** | **Credit note reason code, 1..1** (code list not found — **verify**) | existing `credit_notes.reason` (return / rebate / price_correction / damage / bad_debt), mapped by `creditNoteReasonCode()` | 🟡 |
| IBT-025 | Preceding invoice reference | `credit_notes.linked_invoice_id` (optional today) | ❌ must be required for an e-credit note |

## 3. Transaction type flags (BTAE-02, eight 0/1 positions)
1 free trade zone · 2 deemed supply · 3 profit margin scheme · 4 summary invoice · 5 continuous supply · 6 agent billing (disclosed agent) · 7 e-commerce · 8 exports. Example `00000001` = export. Related optional terms: BTAE-01 beneficiary id (free zone), BTAE-14 principal id (agent), BTAE-05/06 contract value and billing frequency (continuous supply).

For an auto-parts or trading company, positions 1, 7 and 8 are the realistic ones; the others default to 0.

## 4. New data (phase172 — additive, nullable, no posting change; 9 columns, 8 checks)

| Table | Column | Why |
|---|---|---|
| `companies` | `peppol_endpoint_id text` | IBT-034 (0235 TIN). Entered explicitly; not derived from the TRN until the TIN rule is confirmed |
| `companies` | `emirate_code text` CHECK in 7 codes | IBT-039 |
| `companies` | `registration_type text` | BTAE-15 (code list to confirm) |
| `contacts` | `peppol_endpoint_id text` | IBT-049 |
| `contacts` | `emirate_code text` | IBT-054 |
| `contacts` | `is_free_zone boolean default false` | default for flag 1 |
| `invoices` | `transaction_flags char(8) default '00000000'` CHECK `^[01]{8}$` | BTAE-02 (export bit kept in step with `is_export`) |
| `invoice_items` | `exemption_reason_code text` | IBT-120/121 when category E |
| `products` | `default_exemption_reason_code text` | default for the line |

Emirate codes proposed: ISO 3166-2:AE — AE-AZ Abu Dhabi, AE-DU Dubai, AE-SH Sharjah, AE-AJ Ajman, AE-UQ Umm Al Quwain, AE-RK Ras Al Khaimah, AE-FU Fujairah (**verify** PINT AE expects these and not names).

UI (E1): Settings → Company gets "E-invoicing (UAE)" fields; the contact form gets Peppol ID, emirate, free-zone; the invoice editor gets a small "Transaction type" section (free zone / e-commerce / export) shown only for UAE companies; the credit note keeps its existing reason (no new field). The existing readiness hint (`eInvoiceReadiness`) lists what is missing. All strings EN + AR.

Formatter (E1): `pint-ae.ts` adds BTAE-07, BTAE-02, 380/480, endpoints with scheme 0235, emirate, item description, gross price and base quantity, payment due date, AED amounts when the currency is not AED, and a credit-note variant. Golden-file tests for invoice, out-of-scope invoice, export and credit note.

## 5. Open questions (to close before building)
1. The MoF V1.0 mandatory list — 51 fields. Download it by hand from mof.gov.ae and compare with §1 (the agent could not).
2. Is the Peppol endpoint the 10-digit TIN, the 15-digit TRN, or something the ASP assigns? (EAS says 0235 = TIN.)
3. Emirate code format for IBT-039 / IBT-054.
4. Credit note type code value and the BTAE-03 reason code list.
5. Whether AED line amounts (BTAE-10/08) are mandatory for foreign-currency documents.

Questions 2–5 are exactly what an ASP sandbox answers, so they can also be closed in E6.

## 6. As built (phase172)
- Migration `supabase/migrations/20261204000001_phase172_uae_einvoice_fields.sql` (9 columns, 8 checks). Applied twice on local staging; **not on production yet**. Apply it on production **before** the web deploy: the company and customer forms write the new columns.
- `src/lib/uae-einvoice.ts` (lists and flag helpers), readiness check returns translation keys (`einvReady.*`), screens: Settings → Company, customer form, invoice editor (transaction type), product forms (exemption reason).
- Confirmed-invoice flag changes are saved by `invoices.setTransactionFlags` (a plain column update), so `save_invoice_edit` (posting) is untouched.
- Generator `src/lib/einvoice/pint-ae.ts`: endpoints 0235, emirate, UUID, due date, BTAE-02 as the type code's `name`, 380/480/381, net/gross price, exemption reason, AED tax total, rounding, credit note (`assembleCanonicalFromCreditNote`). The credit-note screen action comes in E2.
- Still to confirm in the ASP sandbox: the element that carries BTAE-03 (sent as `DiscrepancyResponse/ResponseCode`), the credit-note type code (381), AED line amounts.
