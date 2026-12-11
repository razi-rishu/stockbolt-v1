/**
 * B3 — draws the ZATCA QR code as an SVG. Built synchronously from the
 * payload, so the code is on the page before an automatic print starts.
 * The phase 2 QR (signed, ~400 characters) is far denser than phase 1, so
 * the code grows with it: each dot stays at least 0.4 mm, which ordinary
 * printers and phone cameras read. The short phase 1 code keeps 26 mm.
 */
const MIN_DOT_MM = 0.4;
import { qrMatrix } from '@/lib/zatca-qr';

export function ZatcaQrSvg({ payload, sizeMm = 26 }: { payload: string; sizeMm?: number }) {
  const m = qrMatrix(payload);
  const quiet = 2;
  const n = m.size + quiet * 2;
  const mm = Math.max(sizeMm, Math.ceil(n * MIN_DOT_MM));
  const cells: string[] = [];
  for (let r = 0; r < m.size; r++) {
    for (let c = 0; c < m.size; c++) if (m.dark(r, c)) cells.push(`M${c + quiet} ${r + quiet}h1v1h-1z`);
  }
  return (
    <svg data-testid="zatca-qr" viewBox={`0 0 ${n} ${n}`} width={`${mm}mm`} height={`${mm}mm`}
      shapeRendering="crispEdges" role="img" aria-label="ZATCA QR code">
      <rect width={n} height={n} fill="#FFFFFF" />
      <path d={cells.join('')} fill="#000000" />
    </svg>
  );
}
