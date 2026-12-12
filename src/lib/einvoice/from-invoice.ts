/**
 * AC-4D — assemble a CanonicalBuildInput from the real StockBolt rows.
 *
 * Pure mapper (no React, no DB): turns a confirmed invoice + its stored items +
 * the customer + the company + the referenced products into the jurisdiction-
 * neutral CanonicalBuildInput the AC-4B formatters consume. Amounts are taken
 * straight from the stored invoice_items / invoice header — never recomputed.
 *
 * Design notes:
 *  • Supplier GST state code is derived from the company GSTIN (first 2 digits
 *    encode the state) — so no separate company "state" field is needed.
 *  • Buyer state = the contact's captured place-of-supply, else the buyer GSTIN
 *    prefix. Per-line HSN / is_service / default treatment come from the product.
 */
import type { CanonicalBuildInput } from './canonical';
import { packUnitCode } from './unit-codes';
import { creditNoteReasonCode } from '../uae-einvoice';

export type Jurisdiction = 'IN_GST' | 'AE_VAT' | 'OM_VAT';
export type EInvoiceFormat = 'india_gst_json' | 'pint_ae_ubl' | 'pint_om_ubl';

/** India → GST JSON; UAE → PINT AE; Oman → PINT OM; others unsupported. */
export function jurisdictionAndFormat(country_code: string | null | undefined): {
  jurisdiction: Jurisdiction;
  format: EInvoiceFormat;
  supported: boolean;
} {
  if (country_code === 'IN') return { jurisdiction: 'IN_GST', format: 'india_gst_json', supported: true };
  if (country_code === 'AE') return { jurisdiction: 'AE_VAT', format: 'pint_ae_ubl', supported: true };
  // phase198 — Oman Fawtara (Peppol PINT OM).
  if (country_code === 'OM') return { jurisdiction: 'OM_VAT', format: 'pint_om_ubl', supported: true };
  // Other GCC VAT countries have no formatter yet (PINT-AE is UAE-specific).
  return { jurisdiction: 'AE_VAT', format: 'pint_ae_ubl', supported: false };
}

/** The 2-digit GST state code encoded in a GSTIN, if it looks like one. */
function gstinStateCode(tax_id: string | null | undefined): string | null {
  const t = (tax_id ?? '').trim();
  return /^\d{2}/.test(t) ? t.slice(0, 2) : null;
}

// Narrow structural inputs — the real Row types satisfy these by width.
export interface AssembleInput {
  company: {
    name: string; tax_id: string | null; country_code: string | null; address: string | null;
    // phase172 (UAE E1)
    legal_name?: string | null; city?: string | null; is_tax_registered?: boolean | null;
    peppol_endpoint_id?: string | null; emirate_code?: string | null;
    registration_type?: string | null; registration_number?: string | null; registration_authority?: string | null;
    /** phase202 — India PIN code. */
    address_postal?: string | null;
  };
  invoice: {
    invoice_number: string; date: string; currency: string;
    is_export?: boolean | null; reference: string | null;
    subtotal: number; discount_amount: number; tax_amount: number;
    round_off_amount?: number | null; total_amount: number;
    // phase172 (UAE E1)
    id?: string | null; due_date?: string | null; transaction_flags?: string | null; exchange_rate?: number | null;
  };
  customer: {
    name: string; tax_id: string | null;
    buyer_type?: string | null; place_of_supply_code?: string | null; country_code?: string | null;
    address_street?: string | null; address_city?: string | null; address_postal?: string | null;
    peppol_endpoint_id?: string | null; emirate_code?: string | null;   // phase172
  } | null;
  items: Array<{
    description: string | null; product_id: string | null;
    quantity: number; unit_id: string | null; unit_price: number;
    discount_amount: number; line_subtotal: number;
    tax_rate: number | null; tax_amount: number; line_total: number;
    /** phase155 — the pack the line was written in (BOX); null = none. */
    unit_label?: string | null;
    exemption_reason_code?: string | null;   // phase172
  }>;
  products: Array<{
    id: string; name: string; hsn_code?: string | null; default_tax_treatment?: string | null; type?: string | null;
    default_exemption_reason_code?: string | null;   // phase172
    /** phase197 — the product's VAT category; Oman uses it when no treatment is set. */
    tax_category?: string | null;
  }>;
  unitCodeById?: Record<string, string>;
}

export function assembleCanonicalFromInvoice(input: AssembleInput): CanonicalBuildInput {
  const isIndia = input.company.country_code === 'IN';
  const productById = new Map(input.products.map((p) => [p.id, p]));

  return {
    supplier: {
      legal_name: isIndia ? input.company.name : (input.company.legal_name || input.company.name),
      tax_id: input.company.tax_id,
      country_code: input.company.country_code,
      state_code: isIndia ? gstinStateCode(input.company.tax_id) : null,
      address_line: input.company.address,
      // phase202 — India now sends the company's city and PIN code (the IRP
      // and the e-way bill both need them; they used to go out empty).
      city: input.company.city ?? null,
      pincode: isIndia ? (input.company.address_postal ?? null) : null,
      peppol_endpoint_id: input.company.peppol_endpoint_id ?? null,
      emirate_code: input.company.emirate_code ?? null,
      registration: input.company.registration_number
        ? { type: input.company.registration_type ?? null, number: input.company.registration_number, authority: input.company.registration_authority ?? null }
        : null,
    },
    buyer: {
      legal_name: input.customer?.name ?? '',
      tax_id: input.customer?.tax_id ?? null,
      buyer_type: input.customer?.buyer_type ?? null,
      country_code: input.customer?.country_code ?? null,
      place_of_supply_code: input.customer?.place_of_supply_code ?? null,
      state_code: input.customer?.place_of_supply_code
        ?? (isIndia ? gstinStateCode(input.customer?.tax_id) : null),
      address_line: input.customer?.address_street ?? null,
      city: input.customer?.address_city ?? null,
      pincode: input.customer?.address_postal ?? null,
      peppol_endpoint_id: input.customer?.peppol_endpoint_id ?? null,
      emirate_code: input.customer?.emirate_code ?? null,
    },
    document: {
      number: input.invoice.invoice_number,
      date: input.invoice.date,
      currency: input.invoice.currency,
      is_export: !!input.invoice.is_export,
      reference: input.invoice.reference,
      uuid: input.invoice.id ?? null,
      kind: 'invoice',
      due_date: input.invoice.due_date ?? null,
      transaction_flags: input.invoice.transaction_flags ?? null,
      seller_tax_registered: input.company.is_tax_registered ?? true,
      exchange_rate: input.invoice.exchange_rate ?? null,
    },
    lines: input.items.map((it) => {
      const p = it.product_id ? productById.get(it.product_id) : undefined;
      return {
        description: it.description ?? p?.name ?? '',
        hsn_code: p?.hsn_code ?? null,
        is_service: p?.type === 'service',
        quantity: it.quantity,
        unit: it.unit_label ? packUnitCode(it.unit_label, isIndia) : (it.unit_id ? input.unitCodeById?.[it.unit_id] : null) ?? null,
        unit_price: it.unit_price,
        discount_amount: it.discount_amount,
        taxable_value: it.line_subtotal,
        tax_rate: it.tax_rate ?? 0,
        tax_amount: it.tax_amount,
        line_total: it.line_total,
        // phase197 — an Oman product marked exempt / zero rated is so on the
        // e-invoice even without a separate treatment (other countries unchanged).
        default_tax_treatment: p?.default_tax_treatment
          ?? (input.company.country_code === 'OM' && (p?.tax_category === 'exempt' || p?.tax_category === 'zero_rated') ? p.tax_category : null),
        exemption_reason_code: it.exemption_reason_code ?? p?.default_exemption_reason_code ?? null,
      };
    }),
    totals: {
      subtotal: input.invoice.subtotal,
      discount: input.invoice.discount_amount,
      tax_total: input.invoice.tax_amount,
      round_off: input.invoice.round_off_amount ?? 0,
      grand_total: input.invoice.total_amount,
    },
  };
}

// ── phase172 (UAE E1) — credit note ──────────────────────────────────────────
export interface AssembleCreditNoteInput extends Omit<AssembleInput, 'invoice'> {
  credit_note: {
    id?: string | null; credit_note_number: string; date: string; currency: string;
    exchange_rate?: number | null; reason?: string | null;
    subtotal: number; discount_amount: number; tax_amount: number;
    round_off_amount?: number | null; total_amount: number;
  };
  /** The invoice the note corrects. A UAE e-credit note must name it (IBT-025). */
  original: { invoice_number: string; date: string | null; is_export?: boolean | null; transaction_flags?: string | null } | null;
}

/**
 * A confirmed credit note as a canonical document. Amounts are the note's own
 * stored figures (positive, as PINT AE expects on a credit note); the export
 * and transaction-type flags follow the invoice it corrects.
 */
export function assembleCanonicalFromCreditNote(input: AssembleCreditNoteInput): CanonicalBuildInput {
  const cn = input.credit_note;
  const base = assembleCanonicalFromInvoice({
    ...input,
    invoice: {
      invoice_number: cn.credit_note_number, date: cn.date, currency: cn.currency,
      is_export: input.original?.is_export ?? false, reference: null,
      subtotal: cn.subtotal, discount_amount: cn.discount_amount, tax_amount: cn.tax_amount,
      round_off_amount: cn.round_off_amount ?? 0, total_amount: cn.total_amount,
      id: cn.id ?? null, due_date: null,
      transaction_flags: input.original?.transaction_flags ?? null,
      exchange_rate: cn.exchange_rate ?? null,
    },
  });
  base.document = {
    ...base.document,
    kind: 'credit_note',
    preceding: input.original ? { number: input.original.invoice_number, date: input.original.date } : null,
    credit_reason: creditNoteReasonCode(cn.reason),
  };
  return base;
}
