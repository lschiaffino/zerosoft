/**
 * Lectura mínima de ZIP sin dependencias, para el navegador y Node: el directorio central se lee a mano y
 * DecompressionStream descomprime. La usan los stickers Lottie de WhatsApp (lib/wa-lottie.ts) y el import de
 * Excel del CRM (lib/crm-xlsx.ts). Lo descomprimido tiene tope contando los bytes reales, no el tamaño que
 * declara el ZIP (un ZIP armado para explotar puede mentir). Del lado del servidor, con archivos grandes que se
 * leen por rangos, está lib/zip-reader.ts (usa zlib de Node).
 */

export interface ZipEntry {
  name: string;
  /** 0 guardado, 8 deflate. */
  method: number;
  compressedSize: number;
  size: number;
  /** Donde empiezan los datos (después del encabezado local). */
  dataStart: number;
}

/** Las entradas de un ZIP, leídas del directorio central. null si no es un ZIP que se pueda leer o tiene más de `maxEntries`. */
export function readZipEntries(b: Uint8Array, maxEntries: number): ZipEntry[] | null {
  if (b.length < 22) return null;
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  // Fin del directorio central: firma 0x06054b50, en los últimos 22 + 65535 bytes.
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 0xffff); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  if (count > maxEntries) return null;
  const out: ZipEntry[] = [];
  const dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (p + 46 > b.length || view.getUint32(p, true) !== 0x02014b50) return null;
    const method = view.getUint16(p + 10, true);
    const compressedSize = view.getUint32(p + 20, true);
    const size = view.getUint32(p + 24, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const local = view.getUint32(p + 42, true);
    if (p + 46 + nameLen > b.length) return null;
    const name = dec.decode(b.subarray(p + 46, p + 46 + nameLen));
    if (local + 30 > b.length || view.getUint32(local, true) !== 0x04034b50) return null;
    const dataStart = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    if (dataStart + compressedSize > b.length) return null;
    out.push({ name, method, compressedSize, size, dataStart });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

export type InflateResult = { ok: true; data: Uint8Array } | { ok: false; error: 'too_big' | 'invalid' };

/** Descomprime con DecompressionStream, cortando apenas pasa `max` bytes; dice si falló por el tope o por datos rotos. */
export async function inflateChecked(data: Uint8Array, format: 'deflate-raw' | 'gzip', max: number): Promise<InflateResult> {
  if (typeof DecompressionStream === 'undefined') return { ok: false, error: 'invalid' };
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream(format));
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > max) {
        await reader.cancel().catch(() => undefined);
        return { ok: false, error: 'too_big' };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, error: 'invalid' };
  }
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.byteLength;
  }
  return { ok: true, data: out };
}

/** Como inflateChecked, null si no se pudo o pasó el tope. */
export async function inflateLimited(data: Uint8Array, format: 'deflate-raw' | 'gzip', max: number): Promise<Uint8Array | null> {
  const r = await inflateChecked(data, format, max);
  return r.ok ? r.data : null;
}

/** Los bytes de una entrada (guardada o deflate), con tope. Error si usa otro método, está rota o pasa el tope. */
export async function readZipEntry(b: Uint8Array, entry: ZipEntry, max: number): Promise<InflateResult> {
  const data = b.subarray(entry.dataStart, entry.dataStart + entry.compressedSize);
  if (entry.method === 0) return data.byteLength > max ? { ok: false, error: 'too_big' } : { ok: true, data };
  if (entry.method === 8) return inflateChecked(data, 'deflate-raw', max);
  return { ok: false, error: 'invalid' };
}
