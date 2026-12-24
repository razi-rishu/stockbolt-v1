/**
 * Clickable documents — the converters attach links to what a document points
 * at (customer/supplier, products, settled documents, its payments, the
 * document it came from), and the template shows them only on document pages.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  invoiceToDocumentData, vendorPaymentToDocumentData, paymentToDocumentData,
  creditNoteToDocumentData, toPaymentDetailRows, deliveryFromInvoice,
} from '../../src/modules/print/_signature/adapters';

/* eslint-disable @typescript-eslint/no-explicit-any -- partial fixtures for converters */
const contact = { id: 'c1', name: 'YEVHEN TARAN' } as any;
const invoice = {
  id: 'i1', invoice_number: 'INV-1', status: 'confirmed', date: '2026-12-24', currency: 'AED',
  subtotal: 10, tax_amount: 0, total_amount: 10, source_quote_id: 'q1', source_order_id: null,
} as any;
const items = [{ product_id: 'p1', description: 'Filter', quantity: 1, unit_price: 10, line_total: 10 },
               { product_id: null, description: 'Shipping', quantity: 1, unit_price: 0, line_total: 0 }] as any;

describe('document links', () => {
  it('invoice: customer, products and the quote it came from', () => {
    const d = invoiceToDocumentData({ invoice, items, contact, company: null, products: [] } as any);
    expect(d.bill_to.link).toEqual({ type: 'customer', id: 'c1' });
    expect(d.items.map((l) => l.link)).toEqual([{ type: 'product', id: 'p1' }, null]);
    expect(d.related).toEqual([{ type: 'quote', id: 'q1', number: null }]);
  });

  it('a delivery note printed from an invoice keeps the product links', () => {
    const d = deliveryFromInvoice({ invoice, items: [items[0]], contact, company: null, products: [] } as any);
    expect(d?.items[0].link).toEqual({ type: 'product', id: 'p1' });
  });

  it('receipt links the customer and the invoices it paid', () => {
    const input = { payment: { payment_number: 'REC-1', status: 'confirmed', amount: 10, date: '2026-12-24' },
      allocations: [{ doc_id: 'i1', amount_applied: 10 }], contact, company: null,
      invoices: [{ id: 'i1', invoice_number: 'INV-1' }] } as any;
    const d = paymentToDocumentData(input);
    expect(d.bill_to.link).toEqual({ type: 'customer', id: 'c1' });
    expect(d.allocations?.[0].link).toEqual({ type: 'invoice', id: 'i1' });
  });

  it('supplier payment links the supplier and the bills it paid', () => {
    const d = vendorPaymentToDocumentData({ payment: { payment_number: 'PAY-1', status: 'confirmed', amount: 5, date: '2026-12-24' },
      allocations: [{ doc_id: 'b1', amount_applied: 5 }], contact, company: null } as any);
    expect(d.bill_to.link).toEqual({ type: 'supplier', id: 'c1' });
    expect(d.allocations?.[0].link).toEqual({ type: 'vendor_bill', id: 'b1' });
  });

  it('credit note links the invoice it is against, with its number', () => {
    const d = creditNoteToDocumentData({ creditNote: { credit_note_number: 'CN-1', status: 'confirmed', date: '2026-12-24',
      linked_invoice_id: 'i1', subtotal: 0, tax_amount: 0, total_amount: 0 }, items: [], contact, company: null,
      products: [], linkedInvoiceNumber: 'INV-1' } as any);
    expect(d.related).toEqual([{ type: 'invoice', id: 'i1', number: 'INV-1' }]);
  });

  it('only receipts and bill payments link from payment details', () => {
    const l = { kind: 'payment', id: 'r1', number: 'REC-1', date: '2026-12-24', status: 'confirmed', amount: 1,
      discount: 0, currency: null, account_name: null, account_type: null, account_number: null,
      method: null, reference: null, counterparty: null } as const;
    expect(toPaymentDetailRows('invoice', [l])[0].link).toEqual({ type: 'customer_payment', id: 'r1' });
    expect(toPaymentDetailRows('vendor_bill', [l])[0].link).toEqual({ type: 'vendor_payment', id: 'r1' });
    expect(toPaymentDetailRows('expense', [{ ...l, kind: 'ledger' }])[0].link).toBeNull();
    expect(toPaymentDetailRows('invoice', [{ ...l, kind: 'refund' }])[0].link).toBeNull();
  });

  it('links are on in document pages, off on the Print page and the settings preview', () => {
    const read = (p: string) => readFileSync(p, 'utf8');
    expect(read('src/modules/print/PrintPage.tsx')).not.toMatch(/ConfigurableDocTemplate links/);
    expect(read('src/modules/settings/print-settings.tsx')).not.toMatch(/ConfigurableDocTemplate links/);
    for (const f of ['sales/invoice-editor', 'sales/payment-editor', 'purchasing/vendor-bill-editor', 'purchasing/vendor-payment-editor']) {
      expect(read(`src/modules/${f}.tsx`)).toMatch(/<ConfigurableDocTemplate links /);
    }
    expect(read('src/index.css')).toMatch(/@media print \{\s*\.sb-paper-link \{ text-decoration: none/);
  });
});
