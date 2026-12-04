/**
 * Stickers animados de WhatsApp hechos con Lottie (mimetype application/was): el archivo es un ZIP con la animación
 * en JSON (animation/animation.json) y otros archivos de WhatsApp (metadatos, una segunda animación). El navegador lo
 * baja por la ruta del mensaje, lo abre acá (sin dependencias: el ZIP se lee a mano y DecompressionStream lo
 * descomprime) y lo dibuja con lottie-web light (components/groups/wa/LottieSticker.tsx), que no ejecuta expresiones.
 * También acepta el JSON suelto y el .tgs de Telegram (JSON en gzip).
 *
 * Todo tiene tope: el archivo, lo descomprimido, las capas y el tamaño de la animación. Las imágenes que la animación
 * pediría a otra URL se cambian por una transparente: un sticker no hace pedidos a la red.
 */

/** Tope del archivo que se baja (los de WhatsApp pesan decenas de KB). */
export const LOTTIE_MAX_FILE = 1024 * 1024;
/** Tope del JSON descomprimido. */
export const LOTTIE_MAX_JSON = 4 * 1024 * 1024;
const MAX_LAYERS = 2000;
const MAX_SIDE = 4096;
const MAX_FRAMES = 60 * 60 * 10;
const BLANK_GIF = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';

export type StickerView = 'lottie' | 'image' | 'missing';

/** Cómo se dibuja un sticker: con Lottie si lo es y hay archivo; si no hay archivo, el lugar vacío; si no, la imagen. */
export function stickerView(m: { lottie?: boolean; url?: string | null; mime?: string | null }): StickerView {
  if (!m.url) return 'missing';
  const mime = String(m.mime ?? '').split(';')[0].trim().toLowerCase();
  return m.lottie || mime === 'application/was' || mime === 'application/x-tgsticker' ? 'lottie' : 'image';
}

export type LottieContainer = 'zip' | 'gzip' | 'json';

/** Qué es el archivo, por sus primeros bytes. */
export function lottieContainer(b: Uint8Array): LottieContainer | null {
  if (b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04) return 'zip';
  if (b.length >= 2 && b[0] === 0x1f && b[1] === 0x8b) return 'gzip';
  let i = 0;
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) i = 3;
  while (i < b.length && (b[i] === 0x20 || b[i] === 0x09 || b[i] === 0x0a || b[i] === 0x0d)) i++;
  return b[i] === 0x7b ? 'json' : null;
}

export interface ZipEntry {
  name: string;
  /** 0 guardado, 8 deflate. */
  method: number;
  compressedSize: number;
  size: number;
  /** Donde empiezan los datos (después del encabezado local). */
  dataStart: number;
}

/** Las entradas de un ZIP, leídas del directorio central. null si no es un ZIP que se pueda leer. */
export function zipEntries(b: Uint8Array): ZipEntry[] | null {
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
  if (count > 64) return null;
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

/** La animación adentro del ZIP: animation/animation.json; si no está, el primer .json que no sea de metadatos. */
export function pickAnimationEntry(entries: ZipEntry[]): ZipEntry | null {
  const files = entries.filter((e) => !e.name.endsWith('/') && (e.method === 0 || e.method === 8));
  return (
    files.find((e) => e.name === 'animation/animation.json') ??
    files.find((e) => /(^|\/)animation\.json$/i.test(e.name)) ??
    files.find((e) => /\.json$/i.test(e.name) && !/metadata|secondary|manifest/i.test(e.name)) ??
    null
  );
}

/** Descomprime con DecompressionStream, cortando si pasa el tope. */
async function inflate(data: Uint8Array, format: 'deflate-raw' | 'gzip', max: number): Promise<Uint8Array | null> {
  if (typeof DecompressionStream === 'undefined') return null;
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
        return null;
      }
      chunks.push(value);
    }
  } catch {
    return null;
  }
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.byteLength;
  }
  return out;
}

export type LottieData = Record<string, unknown> & { w: number; h: number; fr: number; ip: number; op: number; layers: unknown[] };

const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);

/**
 * Una animación que se puede dibujar: con medidas, cuadros y capas dentro de los topes. Las imágenes que no vienen
 * adentro del archivo (data:) se cambian por una transparente. null si no es una animación Lottie.
 */
export function sanitizeLottie(raw: unknown): LottieData | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const a = raw as Record<string, unknown>;
  if (!num(a.w) || !num(a.h) || !num(a.fr) || !num(a.ip) || !num(a.op) || !Array.isArray(a.layers)) return null;
  const w = a.w as number;
  const h = a.h as number;
  const fr = a.fr as number;
  const ip = a.ip as number;
  const op = a.op as number;
  if (w <= 0 || h <= 0 || w > MAX_SIDE || h > MAX_SIDE || fr <= 0 || fr > 240 || op <= ip || op - ip > MAX_FRAMES) return null;
  if (a.layers.length > MAX_LAYERS) return null;
  const out: LottieData = { ...a, w, h, fr, ip, op, layers: a.layers };
  if (Array.isArray(a.assets)) {
    out.assets = a.assets.map((asset) => {
      if (!asset || typeof asset !== 'object') return asset;
      const x = { ...(asset as Record<string, unknown>) };
      if (typeof x.p === 'string') {
        const embedded = x.p.startsWith('data:image/');
        if (!embedded) {
          x.p = BLANK_GIF;
          x.u = '';
          x.e = 1;
        } else {
          x.u = '';
        }
      }
      return x;
    });
  }
  return out;
}

/** Bytes del sticker (ZIP de WhatsApp, .tgs o JSON) → la animación lista para lottie-web, o null. */
export async function lottieFromBytes(bytes: Uint8Array): Promise<LottieData | null> {
  if (bytes.length === 0 || bytes.length > LOTTIE_MAX_FILE) return null;
  const kind = lottieContainer(bytes);
  let json: Uint8Array | null = null;
  if (kind === 'json') json = bytes;
  else if (kind === 'gzip') json = await inflate(bytes, 'gzip', LOTTIE_MAX_JSON);
  else if (kind === 'zip') {
    const entries = zipEntries(bytes);
    const entry = entries ? pickAnimationEntry(entries) : null;
    if (!entry || entry.size > LOTTIE_MAX_JSON) return null;
    const data = bytes.subarray(entry.dataStart, entry.dataStart + entry.compressedSize);
    json = entry.method === 0 ? data : await inflate(data, 'deflate-raw', LOTTIE_MAX_JSON);
  }
  if (!json || json.length > LOTTIE_MAX_JSON) return null;
  try {
    return sanitizeLottie(JSON.parse(new TextDecoder().decode(json)));
  } catch {
    return null;
  }
}
