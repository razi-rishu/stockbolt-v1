/**
 * UAE e-invoicing E4 (phase175) — reading a supplier's e-invoice.
 * Run: npx vitest run tests/unit/einvoice-inbound.test.ts
 *
 * Round-trips the real PINT AE generator (what another StockBolt company
 * would send us) and a hand-written document using other namespace prefixes,
 * as a different supplier system would.
 */
import { describe, expect, it } from 'vitest';
import { buildCanonicalInvoice, type CanonicalBuildInput } from '../../src/lib/einvoice/canonical';
import { toPintAeUbl } from '../../src/lib/einvoice/pint-ae';
import { readInboundUbl } from '../../api/_lib/einvoice/read-ubl';
import { mockProvider } from '../../api/_lib/einvoice/mock';

function generated(kind: 'invoice' | 'credit_note' = 'invoice'): string {
  const input: CanonicalBuildInput = {
    supplier: { legal_name: 'Gulf Filters & Co', tax_id: '100000000000003', country_code: 'AE', state_code: null, address_line: 'Street 1', city: 'Dubai', pincode: null, peppol_endpoint_id: '1000000003', emirate_code: 'AE-DU' },
    buyer: { legal_name: 'Audit Trading LLC', tax_id: '100000000000012', buyer_type: 'registered', country_code: 'AE', place_of_supply_code: null, state_code: null, address_line: 'Street 2', city: 'Sharjah', pincode: null, peppol_endpoint_id: '1000000012', emirate_code: 'AE-SH' },
    document: { number: 'GF-77', date: '2026-12-05', due_date: '2027-01-04', currency: 'AED', is_export: false, reference: null, kind, preceding: kind === 'credit_note' ? { number: 'GF-70', date: '2026-12-01' } : null, credit_reason: kind === 'credit_note' ? 'return' : null },
    lines: [
      { description: 'Oil filter', hsn_code: null, is_service: false, quantity: 4, unit: 'EA', unit_price: 25, discount_amount: 10, taxable_value: 90, tax_rate: 5, tax_amount: 4.5, line_total: 94.5, default_tax_treatment: null },
      { description: 'Fitting labour', hsn_code: null, is_service: true, quantity: 1, unit: 'EA', unit_price: 50, discount_amount: 0, taxable_value: 50, tax_rate: 5, tax_amount: 2.5, line_total: 52.5, default_tax_treatment: null },
    ],
    totals: { subtotal: 150, discount: 10, tax_total: 7, round_off: 0, grand_total: 147 },
  } as CanonicalBuildInput;
  return toPintAeUbl(buildCanonicalInvoice(input));
}

describe('reading a PINT AE invoice', () => {
  it('reads the header, both parties and the totals', () => {
    const d = readInboundUbl(generated());
    expect(d).toMatchObject({
      kind: 'invoice', number: 'GF-77', issue_date: '2026-12-05', due_date: '2027-01-04', type_code: '380', currency: 'AED',
      supplier_name: 'Gulf Filters & Co', supplier_tax_id: '100000000000003', supplier_endpoint: '1000000003',
      buyer_endpoint: '1000000012', tax_total: 7, payable: 147,
    });
  });

  it('reads lines at the net price, so quantity × price = the line amount', () => {
    const [a, b] = readInboundUbl(generated()).lines;
    expect(a).toMatchObject({ description: 'Oil filter', quantity: 4, unit: 'EA', unit_price: 22.5, line_extension: 90, tax_rate: 5, tax_category: 'S' });
    expect(b).toMatchObject({ description: 'Fitting labour', quantity: 1, unit_price: 50, line_extension: 50 });
  });

  it('reads a credit note and the invoice it corrects', () => {
    const d = readInboundUbl(generated('credit_note'));
    expect(d).toMatchObject({ kind: 'credit_note', number: 'GF-77', type_code: '381', preceding_number: 'GF-70', due_date: null });
    expect(d.lines).toHaveLength(2);
  });
});

describe('reading another system\'s UBL', () => {
  const foreign = `<?xml version="1.0"?>
<!-- sent by some other ERP -->
<ns0:Invoice xmlns:ns0="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:a="urn:cac" xmlns:b="urn:cbc">
  <b:ID>X-1</b:ID><b:IssueDate>2026-12-02</b:IssueDate><b:InvoiceTypeCode>380</b:InvoiceTypeCode>
  <b:DocumentCurrencyCode>USD</b:DocumentCurrencyCode>
  <a:AccountingSupplierParty><a:Party><b:EndpointID schemeID='0235'>1000000099</b:EndpointID>
    <a:PartyName><b:Name>Tom &amp; Jerry Parts</b:Name></a:PartyName>
    <a:PartyTaxScheme><b:CompanyID> 100000000000099 </b:CompanyID><a:TaxScheme><b:ID>VAT</b:ID></a:TaxScheme></a:PartyTaxScheme>
  </a:Party></a:AccountingSupplierParty>
  <a:PaymentMeans><b:PaymentDueDate>2026-12-30</b:PaymentDueDate></a:PaymentMeans>
  <a:TaxTotal><b:TaxAmount currencyID="USD">5.00</b:TaxAmount></a:TaxTotal>
  <a:TaxTotal><b:TaxAmount currencyID="AED">18.36</b:TaxAmount></a:TaxTotal>
  <a:LegalMonetaryTotal><b:AllowanceTotalAmount currencyID="USD">10.00</b:AllowanceTotalAmount><b:PayableAmount currencyID="USD">95.00</b:PayableAmount></a:LegalMonetaryTotal>
  <a:InvoiceLine><b:ID>1</b:ID><b:InvoicedQuantity unitCode="H87">2</b:InvoicedQuantity><b:LineExtensionAmount currencyID="USD">100.00</b:LineExtensionAmount>
    <a:Item><b:Name><![CDATA[Brake pad <front>]]></b:Name><a:SellersItemIdentification><b:ID>BP-1</b:ID></a:SellersItemIdentification>
      <a:ClassifiedTaxCategory><b:ID>S</b:ID><b:Percent>5</b:Percent></a:ClassifiedTaxCategory></a:Item>
    <a:Price><b:PriceAmount currencyID="USD">100.00</b:PriceAmount><b:BaseQuantity>2</b:BaseQuantity></a:Price>
  </a:InvoiceLine>
</ns0:Invoice>`;

  it('ignores prefixes and reads trade name, padded TRN, due date in payment means, CDATA', () => {
    const d = readInboundUbl(foreign);
    expect(d).toMatchObject({
      number: 'X-1', currency: 'USD', supplier_name: 'Tom & Jerry Parts', supplier_tax_id: '100000000000099',
      supplier_endpoint: '1000000099', due_date: '2026-12-30', tax_total: 5, payable: 95, allowance_total: 10, buyer_endpoint: null,
    });
    expect(d.lines[0]).toMatchObject({ description: 'Brake pad <front>', quantity: 2, unit_price: 50, seller_item_id: 'BP-1', unit: 'H87' });
  });

  it('refuses something that is not an invoice or credit note', () => {
    expect(() => readInboundUbl('<Order><ID>1</ID></Order>')).toThrow('Not a UBL');
  });
});

describe('pretend provider — received documents', () => {
  it('turns a document_received event into a delivery and keeps the logged copy small', () => {
    const xml = generated();
    const [ev] = mockProvider.parseWebhook(JSON.stringify({ event_id: 'in-1', type: 'document_received', message_id: 'M-IN-1', receiver: '1000000012', xml }));
    expect(ev.document).toEqual({ receiver: '1000000012', kind: undefined, xml });
    expect(JSON.stringify(ev.raw)).not.toContain('<Invoice');
  });
});
