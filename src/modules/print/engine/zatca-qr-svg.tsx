/**
 * B3 — draws the ZATCA QR code as an SVG. Built synchronously from the
 * payload, so the code is on the page before an automatic print starts.
 */
import { qrMatrix } from '@/lib/zatca-qr';

export function ZatcaQrSvg({ payload, sizeMm = 26 }: { payload: string; sizeMm?: number }) {
  const m = qrMatrix(payload);
  const quiet = 2;
  const n = m.size + quiet * 2;
  const cells: string[] = [];
  for (let r = 0; r < m.size; r++) {
    for (let c = 0; c < m.size; c++) if (m.dark(r, c)) cells.push(`M${c + quiet} ${r + quiet}h1v1h-1z`);
  }
  return (
    <svg data-testid="zatca-qr" viewBox={`0 0 ${n} ${n}`} width={`${sizeMm}mm`} height={`${sizeMm}mm`}
      shapeRendering="crispEdges" role="img" aria-label="ZATCA QR code">
      <rect width={n} height={n} fill="#FFFFFF" />
      <path d={cells.join('')} fill="#000000" />
    </svg>
  );
}
