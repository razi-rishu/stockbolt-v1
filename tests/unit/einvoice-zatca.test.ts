/**
 * ZATCA phase 2, part Z1 — XML builder, hash and input checks (phase194).
 * Run: npx vitest run tests/unit/einvoice-zatca.test.ts
 */
import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { DOMParser } from '@xmldom/xmldom';
import { readFileSync } from 'node:fs';
import { buildCanonicalInvoice, type CanonicalBuildInput } from '../../src/lib/einvoice/canonical';
import {
  buildZatcaXml, checkZatcaInput, zatcaHashText, zatcaInvoiceHash, zatcaKindForBuyer, isSaudiVatNumber,
  ZATCA_FIRST_PIH, type ZatcaExtras,
} from '../../src/lib/einvoice/zatca';

function saInput(over: Partial<CanonicalBuildInput> = {}): CanonicalBuildInput {
  return {
    supplier: { legal_name: 'Riyadh Auto Parts Co', tax_id: '300000000000003', country_code: 'SA', state_code: null, address_line: 'King Fahd Rd', city: 'Riyadh', pincode: null },
    buyer: { legal_name: 'Najd Motors & Sons', tax_id: '311111111111113', buyer_type: 'registered', country_code: 'SA', place_of_supply_code: null, state_code: null, address_line: 'Olaya St', city: 'Riyadh', pincode: '12244' },
    document: { number: 'INV-1001', date: '2026-12-20', currency: 'SAR', is_export: false, reference: null },
    lines: [
      { description: 'Brake pad <front>', hsn_code: null, is_service: false, quantity: 4, unit: 'PCE', unit_price: 100, discount_amount: 20, taxable_value: 380, tax_rate: 15, tax_amount: 57, line_total: 437, default_tax_treatment: null },
      { description: 'Labour', hsn_code: null, is_service: true, quantity: 1.5, unit: 'HUR', unit_price: 80, discount_amount: 0, taxable_value: 120, tax_rate: 15, tax_amount: 18, line_total: 138, default_tax_treatment: null },
    ],
    totals: { subtotal: 500, discount: 20, tax_total: 75, round_off: 0, grand_total: 575 },
    ...over,
  };
}

const seller = { street: 'King Fahd Rd', building_number: '1234', district: 'Al Olaya', city: 'Riyadh', postal_code: '12211', country_code: 'SA' };
const buyerAddr = { street: 'Olaya St', building_number: '5678', district: 'Al Malaz', city: 'Riyadh', postal_code: '12244', country_code: 'SA' };

function extras(over: Partial<ZatcaExtras> = {}): ZatcaExtras {
  return {
    kind: 'standard', doc_type: 'invoice', icv: 1, pih: ZATCA_FIRST_PIH,
    uuid: '3cf5ee18-ee25-44ea-a444-2c37ba7f28be', issue_time: '14:05:09', payment_means: '30',
    seller: { address: seller, id: { scheme: 'CRN', value: '1010010000' } },
    buyer: { address: buyerAddr, id: null },
    ...over,
  };
}

function parse(xml: string) {
  const errors: string[] = [];
  const doc = new DOMParser({ onError: (_l: string, m: string) => { errors.push(m); } }).parseFromString(xml, 'text/xml');
  return { doc, errors };
}
const tags = (xml: string) => [...xml.matchAll(/<(c(?:ac|bc):[A-Za-z]+)[ >]/g)].map((m) => m[1]);

describe('ZATCA first PIH', () => {
  it('is base64 of the hex SHA-256 of "0", and the database default matches', () => {
    const hex = createHash('sha256').update('0').digest('hex');
    expect(ZATCA_FIRST_PIH).toBe(Buffer.from(hex).toString('base64'));
    const sql = readFileSync('supabase/migrations/20261222000001_phase194_zatca_z1_document.sql', 'utf8');
    expect(sql).toContain(`DEFAULT '${ZATCA_FIRST_PIH}'`);
  });
});

describe('buildZatcaXml — standard invoice', () => {
  const inv = buildCanonicalInvoice(saInput());
  const xml = buildZatcaXml(inv, extras());

  it('is well-formed, canonical-style (no whitespace between tags, nothing self-closed)', () => {
    expect(parse(xml).errors).toEqual([]);
    const body = xml.split('\n')[1];
    expect(xml.split('\n')).toHaveLength(2);
    expect(body).not.toMatch(/>\s+</);
    expect(body).not.toMatch(/\/>/);
  });

  it('puts the header elements in ZATCA order', () => {
    const order = ['cbc:ProfileID', 'cbc:ID', 'cbc:UUID', 'cbc:IssueDate', 'cbc:IssueTime', 'cbc:InvoiceTypeCode',
      'cbc:DocumentCurrencyCode', 'cbc:TaxCurrencyCode', 'cac:AdditionalDocumentReference', 'cac:Signature',
      'cac:AccountingSupplierParty', 'cac:AccountingCustomerParty', 'cac:Delivery', 'cac:PaymentMeans',
      'cac:TaxTotal', 'cac:LegalMonetaryTotal', 'cac:InvoiceLine'];
    const seen = tags(xml);
    const firsts = order.map((t) => seen.indexOf(t));
    expect(firsts.every((i) => i >= 0)).toBe(true);
    expect([...firsts].sort((a, b) => a - b)).toEqual(firsts);
  });

  it('carries the type, chain values, parties and totals', () => {
    expect(xml).toContain('<cbc:ProfileID>reporting:1.0</cbc:ProfileID>');
    expect(xml).toContain('<cbc:InvoiceTypeCode name="0100000">388</cbc:InvoiceTypeCode>');
    expect(xml).toContain('<cac:AdditionalDocumentReference><cbc:ID>ICV</cbc:ID><cbc:UUID>1</cbc:UUID></cac:AdditionalDocumentReference>');
    expect(xml).toContain(`<cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">${ZATCA_FIRST_PIH}</cbc:EmbeddedDocumentBinaryObject>`);
    expect(xml).toContain('<cac:PartyIdentification><cbc:ID schemeID="CRN">1010010000</cbc:ID></cac:PartyIdentification>');
    expect(xml).toContain('<cbc:StreetName>King Fahd Rd</cbc:StreetName><cbc:BuildingNumber>1234</cbc:BuildingNumber><cbc:CitySubdivisionName>Al Olaya</cbc:CitySubdivisionName><cbc:CityName>Riyadh</cbc:CityName><cbc:PostalZone>12211</cbc:PostalZone>');
    expect(xml).toContain('<cbc:RegistrationName>Najd Motors &amp; Sons</cbc:RegistrationName>');
    expect(xml).toContain('<cbc:CompanyID>311111111111113</cbc:CompanyID>');
    expect(xml).toContain('<cac:Delivery><cbc:ActualDeliveryDate>2026-12-20</cbc:ActualDeliveryDate></cac:Delivery>');
    expect(xml).toContain('<cac:TaxTotal><cbc:TaxAmount currencyID="SAR">75.00</cbc:TaxAmount></cac:TaxTotal>');
    expect(xml).toContain('<cbc:TaxableAmount currencyID="SAR">500.00</cbc:TaxableAmount>');
    expect(xml).toContain('<cbc:TaxInclusiveAmount currencyID="SAR">575.00</cbc:TaxInclusiveAmount>');
    expect(xml).toContain('<cbc:PayableAmount currencyID="SAR">575.00</cbc:PayableAmount>');
  });

  it('writes lines with net price, quantity and line VAT', () => {
    expect(xml).toContain('<cbc:Name>Brake pad &lt;front&gt;</cbc:Name>');
    expect(xml).toContain('<cbc:InvoicedQuantity unitCode="PCE">4</cbc:InvoicedQuantity><cbc:LineExtensionAmount currencyID="SAR">380.00</cbc:LineExtensionAmount>');
    expect(xml).toContain('<cbc:PriceAmount currencyID="SAR">95.00</cbc:PriceAmount>');
    expect(xml).toContain('<cbc:TaxAmount currencyID="SAR">57.00</cbc:TaxAmount><cbc:RoundingAmount currencyID="SAR">437.00</cbc:RoundingAmount>');
    expect(xml).toContain('<cbc:InvoicedQuantity unitCode="HUR">1.5</cbc:InvoicedQuantity>');
  });

  it('passes the input checks', () => {
    expect(checkZatcaInput(inv, extras())).toEqual([]);
  });
});

describe('buildZatcaXml — other documents', () => {
  it('simplified invoice without a buyer: type 0200000, empty customer party', () => {
    const inv = buildCanonicalInvoice(saInput({ buyer: { legal_name: '', tax_id: null, buyer_type: null, country_code: null, place_of_supply_code: null, state_code: null, address_line: null, city: null, pincode: null } }));
    const x = extras({ kind: 'simplified', buyer: null, payment_means: '10' });
    const xml = buildZatcaXml(inv, x);
    expect(xml).toContain('<cbc:InvoiceTypeCode name="0200000">388</cbc:InvoiceTypeCode>');
    expect(xml).toContain('<cac:AccountingCustomerParty></cac:AccountingCustomerParty>');
    expect(checkZatcaInput(inv, x)).toEqual([]);
  });

  it('credit note: 381, billing reference, reason', () => {
    const inv = buildCanonicalInvoice(saInput());
    const x = extras({ doc_type: 'credit_note', billing_reference: 'INV-0999', note_reason: 'Goods returned' });
    const xml = buildZatcaXml(inv, x);
    expect(xml).toContain('<cbc:InvoiceTypeCode name="0100000">381</cbc:InvoiceTypeCode>');
    expect(xml).toContain('<cac:BillingReference><cac:InvoiceDocumentReference><cbc:ID>INV-0999</cbc:ID></cac:InvoiceDocumentReference></cac:BillingReference>');
    expect(xml).toContain('<cac:PaymentMeans><cbc:PaymentMeansCode>30</cbc:PaymentMeansCode><cbc:InstructionNote>Goods returned</cbc:InstructionNote></cac:PaymentMeans>');
    expect(checkZatcaInput(inv, extras({ doc_type: 'credit_note' })).map((i) => i.code))
      .toEqual(['billing_reference_missing', 'note_reason_missing']);
  });

  it('export line: zero-rated with VATEX-SA-32', () => {
    const inv = buildCanonicalInvoice(saInput({
      document: { number: 'INV-1002', date: '2026-12-20', currency: 'SAR', is_export: true, reference: null },
      lines: [{ description: 'Gearbox', hsn_code: null, is_service: false, quantity: 1, unit: 'PCE', unit_price: 1000, discount_amount: 0, taxable_value: 1000, tax_rate: 0, tax_amount: 0, line_total: 1000, default_tax_treatment: null }],
      totals: { subtotal: 1000, discount: 0, tax_total: 0, round_off: 0, grand_total: 1000 },
    }));
    const xml = buildZatcaXml(inv, extras());
    expect(xml).toContain('<cbc:ID schemeAgencyID="6" schemeID="UN/ECE 5305">Z</cbc:ID><cbc:Percent>0.00</cbc:Percent><cbc:TaxExemptionReasonCode>VATEX-SA-32</cbc:TaxExemptionReasonCode>');
  });
});

describe('ZATCA hash', () => {
  const inv = buildCanonicalInvoice(saInput());
  const plain = buildZatcaXml(inv, extras());
  const signed = buildZatcaXml(inv, extras(), { ubl_extensions: '<ext:UBLExtension>x</ext:UBLExtension>', qr: 'AQ==' });

  it('leaves out the declaration, UBLExtensions, Signature and QR — so signing does not change it', async () => {
    const t = zatcaHashText(signed);
    expect(t.startsWith('<Invoice xmlns=')).toBe(true);
    expect(t).not.toContain('UBLExtensions');
    expect(t).not.toContain('cac:Signature');
    expect(t).not.toContain('<cbc:ID>QR</cbc:ID>');
    expect(t).toContain('<cbc:ID>PIH</cbc:ID>');
    expect(await zatcaInvoiceHash(signed)).toBe(await zatcaInvoiceHash(plain));
  });

  it('is base64 of the binary SHA-256', async () => {
    const want = createHash('sha256').update(zatcaHashText(plain), 'utf8').digest('base64');
    expect(await zatcaInvoiceHash(plain)).toBe(want);
  });

  it('changes when the chain or an amount changes', async () => {
    const h = await zatcaInvoiceHash(plain);
    expect(await zatcaInvoiceHash(buildZatcaXml(inv, extras({ icv: 2 })))).not.toBe(h);
    expect(await zatcaInvoiceHash(buildZatcaXml(inv, extras({ pih: h })))).not.toBe(h);
  });
});

describe('checkZatcaInput', () => {
  it('lists what is missing for a standard invoice', () => {
    const inv = buildCanonicalInvoice(saInput({
      supplier: { legal_name: 'X', tax_id: '123', country_code: 'SA', state_code: null, address_line: null, city: null, pincode: null },
      buyer: { legal_name: 'Walk-in', tax_id: null, buyer_type: null, country_code: 'SA', place_of_supply_code: null, state_code: null, address_line: null, city: null, pincode: null },
      document: { number: 'INV-1', date: '2026-12-20', currency: 'USD', is_export: false, reference: null },
    }));
    const codes = checkZatcaInput(inv, extras({
      seller: { address: { ...seller, building_number: '12', postal_code: '1221', district: '' }, id: null },
      buyer: { address: null, id: null },
    })).map((i) => i.code);
    expect(codes).toEqual(expect.arrayContaining([
      'currency_not_sar', 'seller_vat_invalid', 'seller_id_missing', 'building_number_invalid',
      'postal_code_invalid', 'district_missing', 'address_missing', 'buyer_id_missing',
    ]));
  });

  it('flags lines that do not add up to the document', () => {
    const inv = buildCanonicalInvoice(saInput({ totals: { subtotal: 500, discount: 50, tax_total: 67.5, round_off: 0, grand_total: 517.5 } }));
    expect(checkZatcaInput(inv, extras()).map((i) => i.code)).toContain('totals_mismatch');
  });

  it('Saudi VAT numbers and the invoice kind', () => {
    expect(isSaudiVatNumber('300000000000003')).toBe(true);
    expect(isSaudiVatNumber('300000000000004')).toBe(false);
    expect(isSaudiVatNumber('30000000000003')).toBe(false);
    expect(zatcaKindForBuyer(null)).toBe('simplified');
    expect(zatcaKindForBuyer({ tax_id: '311111111111113' })).toBe('standard');
    expect(zatcaKindForBuyer({ tax_id: null, buyer_type: 'registered' })).toBe('standard');
    expect(zatcaKindForBuyer({ tax_id: '', buyer_type: 'unregistered' })).toBe('simplified');
  });
});
