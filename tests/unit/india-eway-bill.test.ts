/**
 * India e-way bill (phase202, queue item 12b) — the bulk-upload file, the
 * checks, and static checks on the migration.
 * Run: npx vitest run tests/unit/india-eway-bill.test.ts
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildCanonicalInvoice, type CanonicalBuildInput } from '../../src/lib/einvoice/canonical';
import {
  buildEwayBill, checkEwayInput, cleanVehicleNo, ewayConsignmentValue, ewayValidityDays, isVehicleNo,
  EWAY_BULK_VERSION, type EwayTransport,
} from '../../src/lib/einvoice/eway-bill';
import { uqcForUnitCode } from '../../src/lib/einvoice/unit-codes';
import { gstinCheckChar } from '../../src/core/global-config/tax-registration';

const gstin = (first14: string) => first14 + gstinCheckChar(first14);
const SELLER = gstin('27ABCDE1234F1Z');
const BUYER = gstin('29PQRSX5678G1Z');

function input(over: Partial<CanonicalBuildInput> = {}): CanonicalBuildInput {
  return {
    supplier: { legal_name: 'StockBolt Auto', tax_id: SELLER, country_code: 'IN', state_code: '27', address_line: 'MG Rd', city: 'Mumbai', pincode: '400001' },
    buyer: { legal_name: 'Buyer Co', tax_id: BUYER, buyer_type: 'registered', country_code: 'IN', place_of_supply_code: '29', state_code: '29', address_line: 'Link Rd', city: 'Bengaluru', pincode: '560001' },
    document: { number: 'INV-1001', date: '2026-12-01', currency: 'INR', is_export: false, reference: null },
    lines: [
      { description: 'Brake Pad', hsn_code: '8708', is_service: false, quantity: 200, unit: 'PCS', unit_price: 250, discount_amount: 0, taxable_value: 50000, tax_rate: 18, tax_amount: 9000, line_total: 59000, default_tax_treatment: null },
      { description: 'Engine Oil', hsn_code: '27101980', is_service: false, quantity: 10, unit: 'LTR', unit_price: 500, discount_amount: 0, taxable_value: 5000, tax_rate: 18, tax_amount: 900, line_total: 5900, default_tax_treatment: null },
    ],
    totals: { subtotal: 55000, discount: 0, tax_total: 9900, round_off: 0.4, grand_total: 64900.4 },
    ...over,
  };
}
const ROAD: EwayTransport = { trans_mode: 1, distance_km: 850, transporter_id: null, transporter_name: null, trans_doc_no: null, trans_doc_date: null, vehicle_no: 'mh 12 ab 1234', vehicle_type: 'R' };

describe('bulk-upload file', () => {
  it('inter-state: IGST, state codes, round off as other value, totals match the invoice', () => {
    const c = buildCanonicalInvoice(input());
    const f = buildEwayBill(c, ROAD);
    expect(f.version).toBe(EWAY_BULK_VERSION);
    const b = f.billLists[0];
    expect(b).toMatchObject({
      userGstin: SELLER, fromGstin: SELLER, toGstin: BUYER, supplyType: 'O', subSupplyType: 1, docType: 'INV',
      docNo: 'INV-1001', docDate: '01/12/2026', fromPincode: 400001, toPincode: 560001,
      fromStateCode: 27, actualFromStateCode: 27, toStateCode: 29, actualToStateCode: 29, transType: 1,
      totalValue: 55000, cgstValue: 0, sgstValue: 0, igstValue: 9900, otherValue: 0.4, totInvValue: 64900.4,
      transMode: 1, transDistance: '850', vehicleNo: 'MH12AB1234', vehicleType: 'R', mainHsnCode: 8708,
    });
    expect(b.itemList[1]).toMatchObject({ itemNo: 2, hsnCode: 27101980, qtyUnit: 'LTR', taxableAmount: 5000, igstRate: 18, cgstRate: 0, sgstRate: 0 });
  });

  it('intra-state: CGST + SGST at half the rate each', () => {
    const c = buildCanonicalInvoice(input({ buyer: { ...input().buyer, tax_id: gstin('27PQRSX5678G1Z'), place_of_supply_code: '27', state_code: '27' } }));
    const b = buildEwayBill(c, ROAD).billLists[0];
    expect(b.cgstValue).toBe(4950); expect(b.sgstValue).toBe(4950); expect(b.igstValue).toBe(0);
    expect(b.itemList[0]).toMatchObject({ cgstRate: 9, sgstRate: 9, igstRate: 0 });
  });

  it('services are left out, with no round off carried', () => {
    const base = input();
    const c = buildCanonicalInvoice(input({
      lines: [...base.lines, { description: 'Fitting', hsn_code: '998714', is_service: true, quantity: 1, unit: null, unit_price: 1000, discount_amount: 0, taxable_value: 1000, tax_rate: 18, tax_amount: 180, line_total: 1180, default_tax_treatment: null }],
      totals: { subtotal: 56000, discount: 0, tax_total: 10080, round_off: 0, grand_total: 66080 },
    }));
    const b = buildEwayBill(c, ROAD).billLists[0];
    expect(b.itemList).toHaveLength(2);
    expect(b.totalValue).toBe(55000); expect(b.otherValue).toBe(0); expect(b.totInvValue).toBe(64900);
    expect(ewayConsignmentValue(c)).toBe(64900);
  });

  it('unregistered buyer → URP', () => {
    const c = buildCanonicalInvoice(input({ buyer: { ...input().buyer, tax_id: null, buyer_type: 'unregistered' } }));
    expect(buildEwayBill(c, ROAD).billLists[0].toGstin).toBe('URP');
  });
});

describe('checks', () => {
  it('a complete invoice by road with a vehicle passes', () => {
    expect(checkEwayInput(buildCanonicalInvoice(input()), ROAD)).toEqual([]);
  });
  it('lists missing company PIN, customer PIN and HSN', () => {
    const base = input();
    const c = buildCanonicalInvoice(input({
      supplier: { ...base.supplier, pincode: null },
      buyer: { ...base.buyer, pincode: '012345' },
      lines: [{ ...base.lines[0], hsn_code: null }],
    }));
    const keys = checkEwayInput(c, ROAD).map((i) => i.key);
    expect(keys).toEqual(expect.arrayContaining(['eway.err_company_pin', 'eway.err_customer_pin', 'eway.err_line_hsn']));
  });
  it('road needs a vehicle or a transporter; rail needs its receipt', () => {
    const c = buildCanonicalInvoice(input());
    expect(checkEwayInput(c, { ...ROAD, vehicle_no: null }).map((i) => i.key)).toEqual(['eway.err_vehicle_or_transporter']);
    expect(checkEwayInput(c, { ...ROAD, vehicle_no: null, transporter_id: gstin('29TRANS1234T1Z') })).toEqual([]);
    expect(checkEwayInput(c, { ...ROAD, trans_mode: 2, vehicle_no: null }).map((i) => i.key)).toEqual(['eway.err_trans_doc']);
    expect(checkEwayInput(c, { ...ROAD, trans_mode: 2, trans_doc_no: 'RR1', trans_doc_date: '2026-11-30' }).map((i) => i.key)).toEqual(['eway.err_trans_doc_date']);
  });
  it('services only → nothing to do', () => {
    const base = input();
    const c = buildCanonicalInvoice(input({ lines: [{ ...base.lines[0], is_service: true }] }));
    expect(checkEwayInput(c, ROAD).map((i) => i.key)).toEqual(['eway.err_no_goods']);
  });
});

describe('helpers', () => {
  it('vehicle numbers', () => {
    expect(cleanVehicleNo(' ka-01 ab 1234 ')).toBe('KA01AB1234');
    for (const v of ['KA01AB1234', 'DL1CAB1234', '22BH1234AA', 'MH12A1234']) expect(isVehicleNo(v), v).toBe(true);
    for (const v of ['1234', 'KA01AB12345X', 'ABCDEFG']) expect(isVehicleNo(v), v).toBe(false);
  });
  it('validity: 1 day per 200 km, 20 km for over-dimensional cargo', () => {
    expect(ewayValidityDays(0, 'R')).toBe(1);
    expect(ewayValidityDays(200, 'R')).toBe(1);
    expect(ewayValidityDays(201, 'R')).toBe(2);
    expect(ewayValidityDays(850, 'R')).toBe(5);
    expect(ewayValidityDays(45, 'O')).toBe(3);
  });
  it('unit codes map to GST UQC', () => {
    expect(uqcForUnitCode('PCS')).toBe('PCS');
    expect(uqcForUnitCode('KG')).toBe('KGS');
    expect(uqcForUnitCode('LITRE')).toBe('LTR');
    expect(uqcForUnitCode('Box')).toBe('BOX');
    expect(uqcForUnitCode('XYZ')).toBe('OTH');
  });
});

const SQL = readFileSync('supabase/migrations/20261230000001_phase202_india_eway_bills.sql', 'utf8');
describe('phase202 migration', () => {
  it('is additive and idempotent, with tenant isolation and sales.write', () => {
    expect(SQL).toContain('CREATE TABLE IF NOT EXISTS public.eway_bills');
    expect(SQL).not.toMatch(/\b(DROP TABLE|ALTER TABLE public\.(invoices|companies|contacts)|DROP COLUMN)\b/);
    expect(SQL).toContain('ENABLE ROW LEVEL SECURITY');
    expect(SQL).toContain('USING (company_id = current_user_company_id())');
    expect((SQL.match(/has_perm\('sales\.write'\)/g) ?? []).length).toBe(3);
    expect(SQL).toContain('FOR DELETE USING (false)');
    expect(SQL).toContain('REVOKE ALL ON public.eway_bills FROM anon;');
    expect(SQL).toContain("i.status = 'confirmed' AND c.country_code = 'IN'");
  });
});
