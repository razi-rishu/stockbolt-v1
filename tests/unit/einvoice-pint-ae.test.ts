/**
 * UAE PINT AE UBL formatter — invoices and credit notes (AC-4B, phase172 E1).
 * Run: npx vitest run tests/unit/einvoice-pint-ae.test.ts
 *
 * One full-string golden locks the exact format/ordering/indentation of a
 * standard B2B tax invoice; the other cases check the PINT AE terms that differ
 * (export flag, type 480, exempt reason, discount, foreign currency, credit note).
 */
import { describe, it, expect } from 'vitest';
import { buildCanonicalInvoice, type CanonicalBuildInput } from '../../src/lib/einvoice/canonical';
import { toPintAeUbl } from '../../src/lib/einvoice/pint-ae';

function aeInput(over: Partial<CanonicalBuildInput> = {}, doc: Partial<CanonicalBuildInput['document']> = {}): CanonicalBuildInput {
  return {
    supplier: { legal_name: 'StockBolt Auto FZE', tax_id: '100000000000003', country_code: 'AE', state_code: null, address_line: 'Sheikh Zayed Rd', city: 'Dubai', pincode: null, peppol_endpoint_id: '1000000000', emirate_code: 'AE-DU', registration: { type: 'trade_license', number: 'TL-12345', authority: 'DET' } },
    buyer: { legal_name: 'Gulf Motors LLC', tax_id: '100000000000012', buyer_type: 'registered', country_code: 'AE', place_of_supply_code: null, state_code: null, address_line: 'Al Quoz', city: 'Dubai', pincode: null, peppol_endpoint_id: '1000000001', emirate_code: 'AE-DU' },
    document: { number: 'INV-2001', date: '2026-07-05', currency: 'AED', is_export: false, reference: null, uuid: '6f1c2b1e-0000-4000-8000-000000000001', due_date: '2026-08-04', transaction_flags: '00000010', ...doc },
    lines: [{ description: 'Oil Filter', hsn_code: null, is_service: false, quantity: 3, unit: 'PCS', unit_price: 50, discount_amount: 0, taxable_value: 150, tax_rate: 5, tax_amount: 7.5, line_total: 157.5, default_tax_treatment: null }],
    totals: { subtotal: 150, discount: 0, tax_total: 7.5, round_off: 0, grand_total: 157.5 },
    ...over,
  };
}
const xml = (over: Partial<CanonicalBuildInput> = {}, doc: Partial<CanonicalBuildInput['document']> = {}) =>
  toPintAeUbl(buildCanonicalInvoice(aeInput(over, doc)));

const GOLDEN_STANDARD = `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2">
  <cbc:CustomizationID>urn:peppol:pint:billing-1@ae-1</cbc:CustomizationID>
  <cbc:ProfileID>urn:peppol:bis:billing</cbc:ProfileID>
  <cbc:ID>INV-2001</cbc:ID>
  <cbc:UUID>6f1c2b1e-0000-4000-8000-000000000001</cbc:UUID>
  <cbc:IssueDate>2026-07-05</cbc:IssueDate>
  <cbc:DueDate>2026-08-04</cbc:DueDate>
  <cbc:InvoiceTypeCode name="00000010">380</cbc:InvoiceTypeCode>
  <cbc:DocumentCurrencyCode>AED</cbc:DocumentCurrencyCode>
  <cac:AccountingSupplierParty>
    <cac:Party>
      <cbc:EndpointID schemeID="0235">1000000000</cbc:EndpointID>
      <cac:PostalAddress>
        <cbc:StreetName>Sheikh Zayed Rd</cbc:StreetName>
        <cbc:CityName>Dubai</cbc:CityName>
        <cbc:CountrySubentity>AE-DU</cbc:CountrySubentity>
        <cac:Country>
          <cbc:IdentificationCode>AE</cbc:IdentificationCode>
        </cac:Country>
      </cac:PostalAddress>
      <cac:PartyTaxScheme>
        <cbc:CompanyID>100000000000003</cbc:CompanyID>
        <cac:TaxScheme>
          <cbc:ID>VAT</cbc:ID>
        </cac:TaxScheme>
      </cac:PartyTaxScheme>
      <cac:PartyLegalEntity>
        <cbc:RegistrationName>StockBolt Auto FZE</cbc:RegistrationName>
        <cbc:CompanyID>TL-12345</cbc:CompanyID>
      </cac:PartyLegalEntity>
    </cac:Party>
  </cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty>
    <cac:Party>
      <cbc:EndpointID schemeID="0235">1000000001</cbc:EndpointID>
      <cac:PostalAddress>
        <cbc:StreetName>Al Quoz</cbc:StreetName>
        <cbc:CityName>Dubai</cbc:CityName>
        <cbc:CountrySubentity>AE-DU</cbc:CountrySubentity>
        <cac:Country>
          <cbc:IdentificationCode>AE</cbc:IdentificationCode>
        </cac:Country>
      </cac:PostalAddress>
      <cac:PartyTaxScheme>
        <cbc:CompanyID>100000000000012</cbc:CompanyID>
        <cac:TaxScheme>
          <cbc:ID>VAT</cbc:ID>
        </cac:TaxScheme>
      </cac:PartyTaxScheme>
      <cac:PartyLegalEntity>
        <cbc:RegistrationName>Gulf Motors LLC</cbc:RegistrationName>
      </cac:PartyLegalEntity>
    </cac:Party>
  </cac:AccountingCustomerParty>
  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="AED">7.50</cbc:TaxAmount>
    <cac:TaxSubtotal>
      <cbc:TaxableAmount currencyID="AED">150.00</cbc:TaxableAmount>
      <cbc:TaxAmount currencyID="AED">7.50</cbc:TaxAmount>
      <cac:TaxCategory>
        <cbc:ID>S</cbc:ID>
        <cbc:Percent>5.00</cbc:Percent>
        <cac:TaxScheme>
          <cbc:ID>VAT</cbc:ID>
        </cac:TaxScheme>
      </cac:TaxCategory>
    </cac:TaxSubtotal>
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="AED">150.00</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="AED">150.00</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="AED">157.50</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="AED">157.50</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
  <cac:InvoiceLine>
    <cbc:ID>1</cbc:ID>
    <cbc:InvoicedQuantity unitCode="PCS">3</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount currencyID="AED">150.00</cbc:LineExtensionAmount>
    <cac:Item>
      <cbc:Description>Oil Filter</cbc:Description>
      <cbc:Name>Oil Filter</cbc:Name>
      <cac:ClassifiedTaxCategory>
        <cbc:ID>S</cbc:ID>
        <cbc:Percent>5.00</cbc:Percent>
        <cac:TaxScheme>
          <cbc:ID>VAT</cbc:ID>
        </cac:TaxScheme>
      </cac:ClassifiedTaxCategory>
    </cac:Item>
    <cac:Price>
      <cbc:PriceAmount currencyID="AED">50.00</cbc:PriceAmount>
      <cbc:BaseQuantity unitCode="PCS">1</cbc:BaseQuantity>
    </cac:Price>
  </cac:InvoiceLine>
</Invoice>
`;

describe('toPintAeUbl — invoice', () => {
  it('standard B2B tax invoice matches the golden', () => {
    expect(xml()).toBe(GOLDEN_STANDARD);
  });

  it('export sets BTAE-02 position 8 and category Z', () => {
    const out = xml({}, { is_export: true, transaction_flags: '00000000' });
    expect(out).toContain('<cbc:InvoiceTypeCode name="00000001">380</cbc:InvoiceTypeCode>');
    expect(out).toContain('<cbc:ID>Z</cbc:ID>');
  });

  it('a seller outside VAT issues type 480 without its tax registration', () => {
    const out = xml({}, { seller_tax_registered: false });
    expect(out).toContain('>480</cbc:InvoiceTypeCode>');
    const supplier = out.slice(out.indexOf('<cac:AccountingSupplierParty>'), out.indexOf('</cac:AccountingSupplierParty>'));
    expect(supplier).not.toContain('PartyTaxScheme');
  });

  it('an exempt line carries its AE-Exempt reason and no reason on other categories', () => {
    const out = xml({
      lines: [{ description: 'Loan arrangement', hsn_code: null, is_service: true, quantity: 1, unit: 'EA', unit_price: 100, discount_amount: 0, taxable_value: 100, tax_rate: 0, tax_amount: 0, line_total: 100, default_tax_treatment: 'exempt', exemption_reason_code: 'DL8.46.1' }],
      totals: { subtotal: 100, discount: 0, tax_total: 0, round_off: 0, grand_total: 100 },
    });
    expect(out).toContain('<cbc:TaxExemptionReasonCode>DL8.46.1</cbc:TaxExemptionReasonCode>');
    expect(xml()).not.toContain('TaxExemptionReasonCode');
  });

  it('a line discount gives net price with the gross price as base amount', () => {
    const out = xml({
      lines: [{ description: 'Brake Pad', hsn_code: null, is_service: false, quantity: 2, unit: 'PCS', unit_price: 100, discount_amount: 20, taxable_value: 180, tax_rate: 5, tax_amount: 9, line_total: 189, default_tax_treatment: null }],
      totals: { subtotal: 180, discount: 20, tax_total: 9, round_off: 0, grand_total: 189 },
    });
    expect(out).toContain('<cbc:PriceAmount currencyID="AED">90.00</cbc:PriceAmount>');
    expect(out).toContain('<cbc:BaseAmount currencyID="AED">100.00</cbc:BaseAmount>');
  });

  it('a foreign-currency invoice adds the tax total in AED', () => {
    const out = xml({}, { currency: 'USD', exchange_rate: 3.6725 });
    expect(out).toContain('<cbc:TaxCurrencyCode>AED</cbc:TaxCurrencyCode>');
    expect(out).toContain('<cbc:TaxAmount currencyID="AED">27.54</cbc:TaxAmount>');
  });

  it('a cash round-off is shown and the payable amount includes it', () => {
    const out = xml({ totals: { subtotal: 150, discount: 0, tax_total: 7.5, round_off: 0.5, grand_total: 158 } });
    expect(out).toContain('<cbc:TaxInclusiveAmount currencyID="AED">157.50</cbc:TaxInclusiveAmount>');
    expect(out).toContain('<cbc:PayableRoundingAmount currencyID="AED">0.50</cbc:PayableRoundingAmount>');
    expect(out).toContain('<cbc:PayableAmount currencyID="AED">158.00</cbc:PayableAmount>');
  });

  it('escapes text', () => {
    expect(xml({ buyer: { ...aeInput().buyer, legal_name: 'A & B <Parts>' } })).toContain('A &amp; B &lt;Parts&gt;');
  });
});

describe('toPintAeUbl — credit note', () => {
  const cn = () => xml({}, { kind: 'credit_note', number: 'CN-0007', preceding: { number: 'INV-2001', date: '2026-07-05' }, credit_reason: 'return', due_date: '2026-08-04' });

  it('is a CreditNote with type 381, the reason and the original invoice', () => {
    const out = cn();
    expect(out).toContain('<CreditNote xmlns="urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2"');
    expect(out).toContain('<cbc:CreditNoteTypeCode name="00000010">381</cbc:CreditNoteTypeCode>');
    expect(out).toContain('<cbc:ResponseCode>return</cbc:ResponseCode>');
    expect(out).toMatch(/<cac:InvoiceDocumentReference>\s*<cbc:ID>INV-2001<\/cbc:ID>\s*<cbc:IssueDate>2026-07-05<\/cbc:IssueDate>/);
  });

  it('uses credit-note line elements and no due date', () => {
    const out = cn();
    expect(out).toContain('<cac:CreditNoteLine>');
    expect(out).toContain('<cbc:CreditedQuantity unitCode="PCS">3</cbc:CreditedQuantity>');
    expect(out).not.toContain('InvoiceLine');
    expect(out).not.toContain('DueDate');
  });
});
