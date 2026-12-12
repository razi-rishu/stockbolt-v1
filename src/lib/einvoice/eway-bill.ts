/**
 * India e-way bill (phase202, queue item 12b) — the bulk-upload JSON for the
 * e-way bill portal (Generate → Bulk), built from a confirmed invoice.
 *
 * Goods worth more than ₹50,000 per consignment need an e-way bill before they
 * move (CGST Rule 138; a state can set its own intra-state limit). Part A comes
 * from the invoice (the same canonical the IRN e-invoice uses, so the tax split
 * is the posting engine's, never recomputed); Part B is the transport the user
 * types. Services are left out: an e-way bill is for goods.
 *
 * VERIFY against the portal's own bulk tool before relying on it (we could not
 * read the NIC template from here; the layout follows the NIC bulk schema
 * version 1.0.0621, which uses bulk names such as transType / actualFromStateCode
 * where the developer API uses transactionType / actFromStateCode):
 *   - version string and the billLists wrapper
 *   - subSupplyType 3 + toStateCode 99 for exports
 *   - otherValue carrying round off, and totInvValue tolerance
 *   - transDistance 0 = portal works the distance out from the PIN codes
 *   - qtyUnit 'OTH' for a unit with no UQC
 */
import type { CanonicalInvoice, CanonicalLine } from './canonical';
import { normaliseTaxId, taxIdFormatValid } from '@/core/global-config/tax-registration';

export const EWAY_BULK_VERSION = '1.0.0621';
/** Rule 138: an e-way bill is needed above this consignment value (₹). */
export const EWAY_THRESHOLD_INR = 50000;

export type TransMode = 1 | 2 | 3 | 4;   // road, rail, air, ship

export interface EwayTransport {
  trans_mode: TransMode;
  distance_km: number;          // 0 = let the portal work it out
  transporter_id: string | null;
  transporter_name: string | null;
  trans_doc_no: string | null;
  trans_doc_date: string | null; // ISO yyyy-mm-dd
  vehicle_no: string | null;
  vehicle_type: 'R' | 'O';
}

export interface EwayItem {
  itemNo: number; productName: string; productDesc: string; hsnCode: number;
  quantity: number; qtyUnit: string; taxableAmount: number;
  sgstRate: number; cgstRate: number; igstRate: number; cessRate: number; cessNonAdvol: number;
}

export interface EwayBill {
  userGstin: string;
  supplyType: 'O';
  subSupplyType: number;        // 1 supply, 3 export
  subSupplyDesc: string;
  docType: 'INV';
  docNo: string;
  docDate: string;              // dd/mm/yyyy
  fromGstin: string; fromTrdName: string; fromAddr1: string; fromAddr2: string;
  fromPlace: string; fromPincode: number; actualFromStateCode: number; fromStateCode: number;
  toGstin: string; toTrdName: string; toAddr1: string; toAddr2: string;
  toPlace: string; toPincode: number; actualToStateCode: number; toStateCode: number;
  transType: number;            // 1 regular
  dispatchFromGSTIN: string; dispatchFromTradeName: string;
  shipToGSTIN: string; shipToTradeName: string;
  totalValue: number; cgstValue: number; sgstValue: number; igstValue: number;
  cessValue: number; cessNonAdvolValue: number; otherValue: number; totInvValue: number;
  transMode: number; transDistance: string;
  transporterName: string; transporterId: string;
  transDocNo: string; transDocDate: string;
  vehicleNo: string; vehicleType: 'R' | 'O';
  mainHsnCode: number;
  itemList: EwayItem[];
}

export interface EwayBulkFile { version: string; billLists: EwayBill[] }

/** A missing or wrong detail, as a translation key (+ the line it is on). */
export interface EwayIssue { key: string; line?: string }

const r2 = (n: number) => Math.round(n * 100) / 100;   // ₹ is always 2 decimals
const pinNo = (v: string | null | undefined) => { const s = (v ?? '').replace(/\s/g, ''); return /^[1-9][0-9]{5}$/.test(s) ? Number(s) : 0; };
const nicDate = (iso: string | null | undefined) => { if (!iso) return ''; const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`; };
const stateNo = (code: string | null | undefined) => (code && /^\d{1,2}$/.test(code) ? Number(code) : 0);

/** Upper case, no spaces or dashes: "ka 01-ab 1234" → "KA01AB1234". */
export function cleanVehicleNo(v: string | null | undefined): string {
  return (v ?? '').replace(/[\s-]/g, '').toUpperCase();
}

/** Usual Indian registration numbers: KA01AB1234, DL1CAB1234, 22BH1234AA, and temporary TR… numbers. */
export function isVehicleNo(v: string | null | undefined): boolean {
  const s = cleanVehicleNo(v);
  return /^[A-Z]{2}[0-9]{1,2}[A-Z]{0,3}[0-9]{4}$/.test(s)
    || /^[0-9]{2}BH[0-9]{4}[A-Z]{1,2}$/.test(s)
    || /^TR[A-Z0-9]{6,13}$/.test(s);
}

export function isPinCode(v: string | null | undefined): boolean {
  return pinNo(v) > 0;
}

/** Goods lines only; services never move. */
export function ewayGoodsLines(c: CanonicalInvoice): CanonicalLine[] {
  return c.lines.filter((l) => !l.is_service);
}

/** Consignment value of the goods (taxable + tax), for the ₹50,000 hint. */
export function ewayConsignmentValue(c: CanonicalInvoice): number {
  return r2(ewayGoodsLines(c).reduce((s, l) => s + l.taxable_value + l.cgst_amount + l.sgst_amount + l.igst_amount, 0));
}

/** Rough validity in days: 1 per 200 km (20 km for over-dimensional cargo). The portal's date is the one that counts. */
export function ewayValidityDays(distance_km: number, vehicle_type: 'R' | 'O'): number {
  const step = vehicle_type === 'O' ? 20 : 200;
  return Math.max(1, Math.ceil(Math.max(distance_km, 1) / step));
}

function isExport(c: CanonicalInvoice): boolean {
  return c.supply_type === 'EXPWP' || c.supply_type === 'EXPWOP';
}

/** What stops the file from being accepted, in plain words (keys under `eway.err_`). */
export function checkEwayInput(c: CanonicalInvoice, t: EwayTransport): EwayIssue[] {
  const out: EwayIssue[] = [];
  const goods = ewayGoodsLines(c);
  if (goods.length === 0) return [{ key: 'eway.err_no_goods' }];

  const gstin = normaliseTaxId(c.supplier.tax_id);
  if (!gstin || !taxIdFormatValid('IN', gstin)) out.push({ key: 'eway.err_company_gstin' });
  if (!(c.supplier.address_line ?? '').trim()) out.push({ key: 'eway.err_company_address' });
  if (!(c.supplier.city ?? '').trim()) out.push({ key: 'eway.err_company_city' });
  if (!isPinCode(c.supplier.pincode)) out.push({ key: 'eway.err_company_pin' });

  if (!isExport(c)) {
    const buyerGstin = normaliseTaxId(c.buyer.tax_id);
    if (buyerGstin && !taxIdFormatValid('IN', buyerGstin)) out.push({ key: 'eway.err_customer_gstin' });
    if (!isPinCode(c.buyer.pincode)) out.push({ key: 'eway.err_customer_pin' });
    if (!stateNo(c.place_of_supply_code ?? c.buyer.state_code)) out.push({ key: 'eway.err_customer_state' });
  }
  for (const l of goods) {
    if (!/^[0-9]{4,8}$/.test((l.hsn_code ?? '').trim())) out.push({ key: 'eway.err_line_hsn', line: l.description });
  }

  if (!Number.isInteger(t.distance_km) || t.distance_km < 0 || t.distance_km > 4000) out.push({ key: 'eway.err_distance' });
  const tid = normaliseTaxId(t.transporter_id);
  if (tid && !/^[0-9A-Z]{15}$/.test(tid)) out.push({ key: 'eway.err_transporter_id' });
  if (t.trans_mode === 1) {
    // By road: a vehicle number, or a transporter who will add it (Part B later).
    if (t.vehicle_no && !isVehicleNo(t.vehicle_no)) out.push({ key: 'eway.err_vehicle_no' });
    if (!t.vehicle_no && !tid) out.push({ key: 'eway.err_vehicle_or_transporter' });
  } else if (!(t.trans_doc_no ?? '').trim() || !t.trans_doc_date) {
    out.push({ key: 'eway.err_trans_doc' });
  }
  if (t.trans_doc_date && t.trans_doc_date < c.document.date) out.push({ key: 'eway.err_trans_doc_date' });
  return out;
}

/** The bulk-upload file for one invoice. Call checkEwayInput first. */
export function buildEwayBill(c: CanonicalInvoice, t: EwayTransport): EwayBulkFile {
  const goods = ewayGoodsLines(c);
  const exp = isExport(c);
  const fromState = stateNo(c.supplier.state_code);
  const toState = exp ? 99 : stateNo(c.place_of_supply_code ?? c.buyer.state_code);
  const actualTo = exp ? fromState : stateNo(c.buyer.state_code ?? c.place_of_supply_code);
  const items: EwayItem[] = goods.map((l, i) => {
    const intra = l.cgst_amount !== 0 || l.sgst_amount !== 0;
    return {
      itemNo: i + 1,
      productName: l.description.slice(0, 100),
      productDesc: l.description.slice(0, 100),
      hsnCode: Number((l.hsn_code ?? '0').trim()),
      quantity: l.quantity,
      qtyUnit: l.unit || 'OTH',
      taxableAmount: r2(l.taxable_value),
      sgstRate: intra ? l.tax_rate / 2 : 0,
      cgstRate: intra ? l.tax_rate / 2 : 0,
      igstRate: intra ? 0 : (l.igst_amount !== 0 ? l.tax_rate : 0),
      cessRate: 0,
      cessNonAdvol: 0,
    };
  });
  const sum = (f: (l: CanonicalLine) => number) => r2(goods.reduce((s, l) => s + f(l), 0));
  const totalValue = sum((l) => l.taxable_value);
  const cgst = sum((l) => l.cgst_amount);
  const sgst = sum((l) => l.sgst_amount);
  const igst = sum((l) => l.igst_amount);
  // Only goods are on the e-way bill; with no services the invoice's round off
  // is carried as "other" so the total matches the invoice.
  const goodsOnly = goods.length === c.lines.length;
  const otherValue = goodsOnly ? r2(c.totals.grand_total - (totalValue + cgst + sgst + igst)) : 0;
  const totInvValue = r2(totalValue + cgst + sgst + igst + otherValue);
  const biggest = [...goods].sort((a, b) => b.taxable_value - a.taxable_value)[0];
  const gstin = normaliseTaxId(c.supplier.tax_id);
  const buyerGstin = normaliseTaxId(c.buyer.tax_id);

  return {
    version: EWAY_BULK_VERSION,
    billLists: [{
      userGstin: gstin,
      supplyType: 'O',
      subSupplyType: exp ? 3 : 1,
      subSupplyDesc: '',
      docType: 'INV',
      docNo: c.document.number,
      docDate: nicDate(c.document.date),
      fromGstin: gstin,
      fromTrdName: c.supplier.legal_name.slice(0, 100),
      fromAddr1: (c.supplier.address_line ?? '').slice(0, 120),
      fromAddr2: '',
      fromPlace: (c.supplier.city ?? '').slice(0, 50),
      fromPincode: pinNo(c.supplier.pincode),
      actualFromStateCode: fromState,
      fromStateCode: fromState,
      toGstin: exp || !buyerGstin ? 'URP' : buyerGstin,
      toTrdName: c.buyer.legal_name.slice(0, 100),
      toAddr1: (c.buyer.address_line ?? '').slice(0, 120),
      toAddr2: '',
      toPlace: (c.buyer.city ?? '').slice(0, 50),
      toPincode: exp ? 999999 : pinNo(c.buyer.pincode),
      actualToStateCode: actualTo,
      toStateCode: toState,
      transType: 1,
      dispatchFromGSTIN: '', dispatchFromTradeName: '',
      shipToGSTIN: '', shipToTradeName: '',
      totalValue, cgstValue: cgst, sgstValue: sgst, igstValue: igst,
      cessValue: 0, cessNonAdvolValue: 0, otherValue, totInvValue,
      transMode: t.trans_mode,
      transDistance: String(t.distance_km),
      transporterName: (t.transporter_name ?? '').slice(0, 100),
      transporterId: normaliseTaxId(t.transporter_id),
      transDocNo: (t.trans_doc_no ?? '').slice(0, 15),
      transDocDate: nicDate(t.trans_doc_date),
      vehicleNo: cleanVehicleNo(t.vehicle_no),
      vehicleType: t.vehicle_type,
      mainHsnCode: biggest ? Number((biggest.hsn_code ?? '0').trim()) : 0,
      itemList: items,
    }],
  };
}
