/**
 * Oman PINT OM builder (Fawtara part O1, phase197).
 * Run: npx vitest run tests/unit/einvoice-pint-om.test.ts
 */
import { describe, it, expect } from 'vitest';
import { buildCanonicalInvoice, type CanonicalBuildInput } from '../../src/lib/einvoice/canonical';
import {
  buildPintOmXml, checkPintOmInput, omanDocumentUuid, omanKindForBuyer, omanNoteReasonCode,
  omanTransactionType, uuidV5, UUID_V5_PATTERN, OM_EXEMPTION_REASONS, OM_ZERO_RATING_REASONS,
  type OmanExtras,
} from '../../src/lib/einvoice/pint-om';

const UUID = 'a3bb189e-8bf9-5888-9912-ace4e6543002';

function omInput(over: Partial<CanonicalBuildInput> = {}, doc: Partial<CanonicalBuildInput['document']> = {}): CanonicalBuildInput {
  return {
    supplier: { legal_name: 'Muscat Auto Parts LLC', tax_id: 'OM1100003554', country_code: 'OM', state_code: null, address_line: 'Way 3021, Ruwi', city: 'Muscat', pincode: '112', registration: { type: 'other', number: '1234567', authority: null } },
    buyer: { legal_name: 'Sohar Motors SAOC', tax_id: 'OM1100009999', buyer_type: 'registered', country_code: 'OM', place_of_supply_code: null, state_code: null, address_line: 'Industrial Area', city: 'Sohar', pincode: '311' },
    document: { number: 'INV-3001', date: '2027-04-02', currency: 'OMR', is_export: false, reference: null, due_date: '2027-05-02', ...doc },
    lines: [{ description: 'Brake Pad', hsn_code: '870830000000', is_service: false, quantity: 2, unit: 'H87', unit_price: 12.345, discount_amount: 0, taxable_value: 24.69, tax_rate: 5, tax_amount: 1.235, line_total: 25.925, default_tax_treatment: null }],
    totals: { subtotal: 24.69, discount: 0, tax_total: 1.235, round_off: 0, grand_total: 25.925 },
    ...over,
  };
}
const extras = (x: Partial<OmanExtras> = {}): OmanExtras => ({ kind: 'full', uuid: UUID, seller_zone: 'MO', buyer_zone: 'MO', ...x });
const canon = (over: Partial<CanonicalBuildInput> = {}, doc: Partial<CanonicalBuildInput['document']> = {}) => buildCanonicalInvoice(omInput(over, doc));

describe('PINT OM — code lists and helpers', () => {
  it('has 12 exemption and 16 zero-rating reasons', () => {
    expect(OM_EXEMPTION_REASONS[0]).toBe('VATEX-OM-01');
    expect(OM_EXEMPTION_REASONS).toHaveLength(12);
    expect(OM_ZERO_RATING_REASONS.at(-1)).toBe('VATZR-OM-16');
  });
  it('builds the 20-position transaction type', () => {
    expect(omanTransactionType({ kind: 'full', is_export: false, special_zone: false })).toBe('10000000000000000000');
    expect(omanTransactionType({ kind: 'simplified', is_export: false, special_zone: false })).toBe('01000000000000000000');
    expect(omanTransactionType({ kind: 'full', is_export: true, special_zone: true })).toBe('10000010000001000000');
  });
  it('picks full vs simplified from the buyer', () => {
    expect(omanKindForBuyer({ tax_id: 'OM1100009999' })).toBe('full');
    expect(omanKindForBuyer({ tax_id: null, buyer_type: 'unregistered' })).toBe('simplified');
    expect(omanKindForBuyer(null)).toBe('simplified');
  });
  it('maps credit note reasons to CL-02-OM', () => {
    expect(omanNoteReasonCode('return')).toBe('CAN');
    expect(omanNoteReasonCode('price_correction')).toBe('VAL');
    expect(omanNoteReasonCode('bad_debt')).toBe('OTH');
  });
  it('makes RFC 4122 version 5 UUIDs (known vector) and stable document UUIDs', async () => {
    // RFC 4122 / Python uuid.uuid5(NAMESPACE_DNS, 'python.org')
    expect(await uuidV5('python.org', '6ba7b810-9dad-11d1-80b4-00c04fd430c8')).toBe('886313e1-3b8a-5372-9b90-0c9aee199e5d');
    const a = await omanDocumentUuid('6F1C2B1E-0000-4000-8000-000000000001');
    expect(a).toMatch(UUID_V5_PATTERN);
    expect(await omanDocumentUuid('6f1c2b1e-0000-4000-8000-000000000001')).toBe(a);
    expect(await omanDocumentUuid('6f1c2b1e-0000-4000-8000-000000000002')).not.toBe(a);
  });
});

describe('PINT OM — invoice XML', () => {
  it('writes the Oman header, parties and 3-decimal OMR amounts', () => {
    const x = buildPintOmXml(canon(), extras());
    expect(x).toContain('<cbc:CustomizationID>urn:peppol:pint:billing-1@om-1</cbc:CustomizationID>');
    expect(x).toContain(`<cbc:UUID>${UUID}</cbc:UUID>`);
    expect(x).toContain('<cbc:InvoiceTypeCode name="10000000000000000000">380</cbc:InvoiceTypeCode>');
    expect(x).toContain('<cbc:EndpointID schemeID="0248">OM1100003554</cbc:EndpointID>');
    expect(x).toContain('<cbc:CountrySubentityCode>MO</cbc:CountrySubentityCode>');
    expect(x).toContain('<cbc:TaxAmount currencyID="OMR">1.235</cbc:TaxAmount>');
    expect(x).toContain('<cbc:PayableAmount currencyID="OMR">25.925</cbc:PayableAmount>');
    expect(x).toContain('<cbc:PriceAmount currencyID="OMR">12.345</cbc:PriceAmount>');
    expect(x).toContain('<cbc:ItemClassificationCode listID="HS">870830000000</cbc:ItemClassificationCode>');
    expect(x).not.toContain('TaxCurrencyCode');
    expect(checkPintOmInput(canon(), extras())).toEqual([]);
  });

  it('simplified invoice: flag 2, no buyer endpoint, buyer details optional', () => {
    const c = canon({ buyer: { legal_name: '', tax_id: null, buyer_type: 'unregistered', country_code: null, place_of_supply_code: null, state_code: null, address_line: null, city: null, pincode: null } });
    const x = buildPintOmXml(c, extras({ kind: 'simplified', buyer_zone: null }));
    expect(x).toContain('name="01000000000000000000"');
    expect(x.match(/EndpointID/g)).toHaveLength(2); // seller open + close tag only
    expect(checkPintOmInput(c, extras({ kind: 'simplified', buyer_zone: null }))).toEqual([]);
  });

  it('exempt and zero-rated lines carry their reason codes', () => {
    const c = canon({
      lines: [
        { description: 'Insurance', hsn_code: null, is_service: true, quantity: 1, unit: 'C62', unit_price: 10, discount_amount: 0, taxable_value: 10, tax_rate: 0, tax_amount: 0, line_total: 10, default_tax_treatment: 'exempt', exemption_reason_code: 'VATEX-OM-01' },
        { description: 'Medicine', hsn_code: '300490000000', is_service: false, quantity: 1, unit: 'H87', unit_price: 5, discount_amount: 0, taxable_value: 5, tax_rate: 0, tax_amount: 0, line_total: 5, default_tax_treatment: 'zero_rated', exemption_reason_code: 'VATZR-OM-02' },
      ],
      totals: { subtotal: 15, discount: 0, tax_total: 0, round_off: 0, grand_total: 15 },
    });
    const x = buildPintOmXml(c, extras());
    expect(x).toContain('<cbc:TaxExemptionReasonCode>VATEX-OM-01</cbc:TaxExemptionReasonCode>');
    expect(x).toContain('<cbc:TaxExemptionReasonCode>VATZR-OM-02</cbc:TaxExemptionReasonCode>');
    expect(checkPintOmInput(c, extras())).toEqual([]);
  });

  it('an export defaults the zero-rating reason and sets flag 7', () => {
    const c = canon({ buyer: { legal_name: 'Dubai Spares', tax_id: null, buyer_type: 'registered', country_code: 'AE', place_of_supply_code: null, state_code: null, address_line: 'Deira', city: 'Dubai', pincode: null },
      lines: [{ description: 'Brake Pad', hsn_code: '870830000000', is_service: false, quantity: 1, unit: 'H87', unit_price: 10, discount_amount: 0, taxable_value: 10, tax_rate: 0, tax_amount: 0, line_total: 10, default_tax_treatment: null }],
      totals: { subtotal: 10, discount: 0, tax_total: 0, round_off: 0, grand_total: 10 } }, { is_export: true });
    const x = buildPintOmXml(c, extras({ buyer_zone: null }));
    expect(x).toContain('name="10000010000000000000"');
    expect(x).toContain('<cbc:TaxExemptionReasonCode>VATZR-OM-10</cbc:TaxExemptionReasonCode>');
    expect(checkPintOmInput(c, extras({ buyer_zone: null }))).toEqual([]);
  });

  it('a full tax invoice needs the buyer VAT number', () => {
    const c = canon({ buyer: { ...omInput().buyer, tax_id: null } });
    expect(checkPintOmInput(c, extras()).map((i) => i.code)).toContain('buyer_vat_missing');
  });

  it('a free-zone buyer sets flag 14', () => {
    expect(buildPintOmXml(canon(), extras({ buyer_zone: 'SEZAD' }))).toContain('name="10000000000001000000"');
  });

  it('a foreign-currency invoice adds the OMR tax total and rate', () => {
    const c = canon({ totals: { subtotal: 100, discount: 0, tax_total: 5, round_off: 0, grand_total: 105 },
      lines: [{ description: 'Pump', hsn_code: '841330000000', is_service: false, quantity: 1, unit: 'H87', unit_price: 100, discount_amount: 0, taxable_value: 100, tax_rate: 5, tax_amount: 5, line_total: 105, default_tax_treatment: null }] },
      { currency: 'USD', exchange_rate: 0.3845 });
    const x = buildPintOmXml(c, extras());
    expect(x).toContain('<cbc:TaxCurrencyCode>OMR</cbc:TaxCurrencyCode>');
    expect(x).toContain('<cbc:CalculationRate>0.3845</cbc:CalculationRate>');
    expect(x).toContain('<cbc:TaxAmount currencyID="USD">5.00</cbc:TaxAmount>');
    expect(x).toContain('<cbc:TaxAmount currencyID="OMR">1.923</cbc:TaxAmount>');
  });
});

describe('PINT OM — credit note and checks', () => {
  it('credit note names the invoice, its UUID and the CL-02-OM reason', () => {
    const c = canon({}, { kind: 'credit_note', number: 'CN-3001', preceding: { number: 'INV-3001', date: '2027-04-02' } });
    const x = buildPintOmXml(c, extras({ note_reason: 'CAN', preceding_uuid: UUID }));
    expect(x).toContain('<CreditNote ');
    expect(x).toContain('<cbc:CreditNoteTypeCode name="10000000000000000000">381</cbc:CreditNoteTypeCode>');
    expect(x).toMatch(/<cac:InvoiceDocumentReference>\s*<cbc:ID>INV-3001<\/cbc:ID>\s*<cbc:UUID>a3bb189e[^<]*<\/cbc:UUID>\s*<cbc:IssueDate>2027-04-02<\/cbc:IssueDate>\s*<cbc:DocumentStatusCode>CAN<\/cbc:DocumentStatusCode>/);
    expect(x).toContain('<cac:CreditNoteLine>');
    expect(checkPintOmInput(c, extras())).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'note_reason_missing' }), expect.objectContaining({ code: 'preceding_uuid_missing' }),
    ]));
  });

  it('flags what a provider would reject', () => {
    const c = canon({ supplier: { legal_name: 'X', tax_id: '12345', country_code: 'OM', state_code: null, address_line: null, city: null, pincode: null },
      lines: [
        { description: 'Exempt thing', hsn_code: null, is_service: true, quantity: 1, unit: 'C62', unit_price: 1, discount_amount: 0, taxable_value: 1, tax_rate: 0, tax_amount: 0, line_total: 1, default_tax_treatment: 'exempt' },
        { description: 'Part', hsn_code: '8708', is_service: false, quantity: 1, unit: 'H87', unit_price: 1, discount_amount: 0, taxable_value: 1, tax_rate: 5, tax_amount: 0.05, line_total: 1.05, default_tax_treatment: null },
        { description: 'RC', hsn_code: null, is_service: true, quantity: 1, unit: 'C62', unit_price: 1, discount_amount: 0, taxable_value: 1, tax_rate: 5, tax_amount: 0.05, line_total: 1.05, default_tax_treatment: 'reverse_charge' },
      ] });
    const codes = checkPintOmInput(c, extras({ seller_zone: null, uuid: 'not-a-uuid' })).map((i) => `${i.severity}:${i.code}`);
    expect(codes).toEqual(expect.arrayContaining([
      'error:seller_vat_invalid', 'error:seller_street_missing', 'error:seller_city_missing', 'error:seller_zone_missing',
      'error:uuid_invalid', 'error:exemption_reason_missing', 'warning:hs_code_length', 'error:category_unsupported',
    ]));
  });

  it('keeps 2-decimal currencies exactly as before in the canonical', () => {
    const c = buildCanonicalInvoice({ ...omInput({}, { currency: 'AED' }), supplier: { ...omInput().supplier, country_code: 'AE' } });
    expect(c.lines[0].unit_price).toBe(12.35);
    expect(canon().lines[0].unit_price).toBe(12.345);
  });
});

import { assembleCanonicalFromInvoice } from '../../src/lib/einvoice/from-invoice';

describe('PINT OM — mapper', () => {
  const base = {
    company: { name: 'Muscat Auto', tax_id: 'OM1100003554', country_code: 'OM', address: 'Ruwi', city: 'Muscat' },
    invoice: { invoice_number: 'INV-1', date: '2027-04-02', currency: 'OMR', reference: null, subtotal: 5, discount_amount: 0, tax_amount: 0, total_amount: 5 },
    customer: null,
    items: [{ description: 'Medicine', product_id: 'p1', quantity: 1, unit_id: null, unit_price: 5, discount_amount: 0, line_subtotal: 5, tax_rate: 0, tax_amount: 0, line_total: 5 }],
    products: [{ id: 'p1', name: 'Medicine', tax_category: 'zero_rated', default_exemption_reason_code: 'VATZR-OM-02' }],
  };
  it('an Oman zero-rated product is zero rated with its reason', () => {
    const c = buildCanonicalInvoice(assembleCanonicalFromInvoice(base));
    expect(c.lines[0].tax_category_code).toBe('Z');
    expect(c.lines[0].zero_rating_reason_code).toBe('VATZR-OM-02');
  });
  it('other countries keep the old rule (treatment only)', () => {
    const c = buildCanonicalInvoice(assembleCanonicalFromInvoice({ ...base, company: { ...base.company, country_code: 'AE' } }));
    expect(c.lines[0].tax_category_code).toBe('S');
  });
});
