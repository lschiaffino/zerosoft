/**
 * Crew: los archivos del repo de un workspace, para la pestaña Archivos (editor, vista previa de imágenes, PDFs y
 * Markdown).
 * Lógica pura y el script que corre en la VM; nada va a la base.
 *
 * Seguridad: el camino llega del navegador. Se acepta solo uno relativo, sin `..`, sin barras invertidas ni caracteres
 * de control y fuera de `.git/`; en la VM, además, el script resuelve los enlaces simbólicos y se niega si el archivo
 * cae fuera del repo. Guardar compara el hash de lo que abriste con lo que hay: si el agente lo cambió mientras tanto,
 * no se pisa (409). Un PDF se manda solo si empieza como un PDF (`%PDF-`); el navegador lo dibuja con pdf.js en un
 * canvas, sin ejecutar nada del archivo.
 */

/** El PDF va en base64 dentro del JSON: 3 MB son ~4 MB de respuesta, debajo del tope de 4,5 MB de una función. */
export const FILE_LIMITS = { list: 5000, text: 512 * 1024, image: 2 * 1024 * 1024, pdf: 3 * 1024 * 1024, path: 400 } as const;

export type RepoFileKind = 'text' | 'image' | 'pdf' | 'binary' | 'too_large';

export interface RepoFile {
  path: string;
  kind: RepoFileKind;
  size: number;
  /** sha256 en hex de lo que hay (para guardar sin pisar cambios ajenos); '' si no se lee. */
  sha: string;
  /** Texto (kind text). */
  text?: string;
  /** data: URL (kind image o pdf). */
  dataUrl?: string;
}

const IMAGE_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  bmp: 'image/bmp',
};

export function imageMime(path: string): string | null {
  const ext = /\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase() ?? '';
  return IMAGE_MIME[ext] ?? null;
}

export function isPdfPath(path: string): boolean {
  return /\.pdf$/i.test(path);
}

/** Si el archivo se lee entero en base64 (imagen o PDF) y con qué tipo; null si es texto o binario. */
export function mediaOf(path: string): { kind: 'image' | 'pdf'; mime: string } | null {
  const img = imageMime(path);
  if (img) return { kind: 'image', mime: img };
  return isPdfPath(path) ? { kind: 'pdf', mime: 'application/pdf' } : null;
}

/** Los primeros bytes de un PDF de verdad (la cabecera puede venir después de hasta 1 KB de basura). */
export function looksLikePdf(buf: Uint8Array): boolean {
  return String.fromCharCode(...buf.subarray(0, 1024)).includes('%PDF-');
}

export function isMarkdownPath(path: string): boolean {
  return /\.(md|markdown|mdx)$/i.test(path);
}

/** Un camino relativo al repo que se puede leer o escribir. */
export function isRepoPath(v: unknown): v is string {
  if (typeof v !== 'string' || !v || v.length > FILE_LIMITS.path) return false;
  if (v.startsWith('/') || v.includes('\\') || /[\x00-\x1f\x7f]/.test(v)) return false;
  const parts = v.split('/');
  if (parts.some((p) => p === '' || p === '.' || p === '..')) return false;
  return parts[0] !== '.git';
}

/**
 * El script de la VM (`node -e`, corre en el repo). CREW_FILES_OP:
 * - list: los archivos del repo (versionados y nuevos, sin los ignorados), uno por línea en JSON { files, more }.
 * - read (CREW_FILE, CREW_MEDIA image|pdf o vacío): { kind, size, sha, text? , b64? }. Un "PDF" que no tiene la
 *   cabecera %PDF- vuelve como binario.
 * - write (CREW_FILE, CREW_BASE, el contenido en CREW_SRC): escribe solo si el archivo existe, es del repo y su hash
 *   es CREW_BASE; sale 3 si cambió y 4 si no se puede. Imprime { sha } nuevo.
 */
export const FILES_SCRIPT = `'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto'), cp = require('child_process');
const REPO = fs.realpathSync(process.cwd());
const op = process.env.CREW_FILES_OP;
const out = (o) => process.stdout.write(JSON.stringify(o));
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const inRepo = (p) => p === REPO || p.startsWith(REPO + path.sep);
function target(rel) {
  const abs = path.resolve(REPO, rel);
  if (!inRepo(abs)) process.exit(4);
  let real;
  try { real = fs.realpathSync(abs); } catch { process.exit(5); }
  if (!inRepo(real) || real.split(path.sep).includes('.git')) process.exit(4);
  const st = fs.statSync(real);
  if (!st.isFile()) process.exit(4);
  return { real, st };
}
if (op === 'list') {
  const raw = cp.execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], { cwd: REPO, maxBuffer: 64 * 1024 * 1024 }).toString('utf8');
  const files = raw.split('\\0').filter(Boolean);
  files.sort();
  out({ files: files.slice(0, ${FILE_LIMITS.list}), more: Math.max(0, files.length - ${FILE_LIMITS.list}) });
} else if (op === 'read') {
  const { real, st } = target(process.env.CREW_FILE || '');
  const media = process.env.CREW_MEDIA || '';
  const cap = media === 'image' ? ${FILE_LIMITS.image} : media === 'pdf' ? ${FILE_LIMITS.pdf} : ${FILE_LIMITS.text};
  if (st.size > cap) { out({ kind: 'too_large', size: st.size, sha: '' }); process.exit(0); }
  const buf = fs.readFileSync(real);
  if (media === 'pdf' && !buf.subarray(0, 1024).toString('latin1').includes('%PDF-')) { out({ kind: 'binary', size: st.size, sha: '' }); process.exit(0); }
  if (media === 'image' || media === 'pdf') { out({ kind: media, size: st.size, sha: sha(buf), b64: buf.toString('base64') }); process.exit(0); }
  if (buf.subarray(0, 8192).includes(0)) { out({ kind: 'binary', size: st.size, sha: '' }); process.exit(0); }
  out({ kind: 'text', size: st.size, sha: sha(buf), text: buf.toString('utf8') });
} else if (op === 'write') {
  const src = process.env.CREW_SRC || '';
  const { real } = target(process.env.CREW_FILE || '');
  try {
    if (fs.lstatSync(path.resolve(REPO, process.env.CREW_FILE || '')).isSymbolicLink()) process.exit(4);
    if (sha(fs.readFileSync(real)) !== (process.env.CREW_BASE || '')) process.exit(3);
    const next = fs.readFileSync(src);
    fs.writeFileSync(real, next);
    fs.rmSync(src, { force: true });
    out({ sha: sha(next) });
  } catch (e) {
    fs.rmSync(src, { force: true });
    process.exit(4);
  }
} else process.exit(2);
`;
