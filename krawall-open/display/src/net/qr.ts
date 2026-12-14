// QR-Code als SVG (für den Beitritts-Link auf dem Display).

import qrcode from 'qrcode-generator';

/** Ruhezone um den Code in Modulen. */
const MARGIN = 3;

export function qrSvg(text: string): string {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const size = n + MARGIN * 2;
  let path = '';
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      if (qr.isDark(row, col)) path += `M${col + MARGIN} ${row + MARGIN}h1v1h-1z`;
    }
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img" aria-label="QR-Code zum Beitreten">` +
    `<rect width="${size}" height="${size}" fill="#fff"/><path d="${path}" fill="#14202b"/></svg>`
  );
}
