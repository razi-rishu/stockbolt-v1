/**
 * Product photos are shown on lists, the till and documents, so they are
 * stored small and in WebP (pre-launch check, 2026-12-23): a JPEG or PNG is
 * scaled to at most MAX_SIDE pixels and re-encoded in the browser before it
 * is uploaded. Anything else (GIF, SVG, a browser that cannot encode WebP),
 * or a result that is not smaller, keeps the original file untouched.
 */
const MAX_SIDE = 1600;
const QUALITY = 0.82;
const CONVERTIBLE = new Set(['image/jpeg', 'image/png']);

export async function toWebp(file: File): Promise<File> {
  if (!CONVERTIBLE.has(file.type) || typeof createImageBitmap !== 'function') return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', QUALITY));
    // Some browsers hand back PNG when they cannot write WebP.
    if (!blob || blob.type !== 'image/webp' || blob.size >= file.size) return file;
    const name = file.name.replace(/\.[^.]+$/, '') + '.webp';
    return new File([blob], name, { type: 'image/webp' });
  } catch (e) {
    // A photo the browser cannot read is still uploaded as it is.
    console.warn('[toWebp] kept the original image', e);
    return file;
  }
}
