/**
 * Saudi ZATCA e-invoicing phase 1 QR code (country audit 2026-12, task B3).
 *
 * Every tax invoice and credit note of a VAT-registered Saudi company carries
 * a QR code holding five fields as TLV (tag, length, UTF-8 value), Base64
 * encoded (ZATCA "E-Invoice Generation Phase" QR rules):
 *   1 seller name · 2 seller VAT number · 3 issue date and time (ISO 8601)
 *   4 invoice total with VAT · 5 VAT total
 * Built at print time from the stored document; nothing is saved. Phase 2
 * (signed XML, Fatoora clearance) adds more tags and is a separate project.
 */
import QRCode from 'qrcode';

export interface ZatcaQrInput {
  seller_name: string;
  vat_number: string;
  /** ISO 8601 date and time of issue, e.g. 2022-04-25T15:30:00Z. */
  timestamp: string;
  total_with_vat: number;
  vat_total: number;
}

/** Decimal text as ZATCA expects it: plain digits, two decimals. */
const amount = (n: number) => (Math.round((Number(n) || 0) * 100) / 100).toFixed(2);

function tlv(tag: number, value: string): number[] {
  const bytes = Array.from(new TextEncoder().encode(value));
  // Phase 1 lengths are one byte: a value over 255 bytes would corrupt the code.
  if (bytes.length > 255) throw new Error(`ZATCA QR field ${tag} is longer than 255 bytes`);
  return [tag, bytes.length, ...bytes];
}

/** The Base64 TLV payload of the QR code. */
export function zatcaQrPayload(x: ZatcaQrInput): string {
  const bytes = [
    ...tlv(1, x.seller_name.trim()),
    ...tlv(2, x.vat_number.trim()),
    ...tlv(3, x.timestamp),
    ...tlv(4, amount(x.total_with_vat)),
    ...tlv(5, amount(x.vat_total)),
  ];
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

/** ISO 8601 issue time in UTC without milliseconds (2022-04-25T15:30:00Z).
 *  Falls back to the document date at midnight when no time is stored. */
export function zatcaTimestamp(created_at: string | null | undefined, date: string): string {
  const d = created_at ? new Date(created_at) : null;
  if (d && !isNaN(d.getTime())) return d.toISOString().replace(/\.\d{3}Z$/, 'Z');
  return `${date}T00:00:00Z`;
}

/** The QR code's dark modules, built synchronously so a print that opens
 *  straight away (POS auto-print) never misses the code. */
export function qrMatrix(text: string): { size: number; dark: (r: number, c: number) => boolean } {
  const qr = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const { size, data } = qr.modules;
  return { size, dark: (r, c) => !!data[r * size + c] };
}
