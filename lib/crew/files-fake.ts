/**
 * Crew: los archivos del repo de un workspace con el corredor de prueba (en memoria, por workspace). Server-only.
 */
import { createHash } from 'crypto';
import { CrewError } from './types';
import { FILE_LIMITS, isRepoPath, mediaOf, looksLikePdf, type RepoFile } from './files';

// Un PNG de 1×1 (un punto gris).
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgAAAAAgAB4iG8MwAAAABJRU5ErkJggg==', 'base64');

/** Un PDF chico y válido de dos páginas (un rectángulo en cada una), con la tabla xref bien armada. */
function tinyPdf(): Buffer {
  const page = (n: number) => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents ${n} 0 R >>`;
  const draw = (fill: string) => {
    const ops = `${fill} rg 20 20 260 160 re f`;
    return `<< /Length ${ops.length} >>\nstream\n${ops}\nendstream`;
  };
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>', page(5), page(6), draw('0.2 0.4 0.8'), draw('0.9 0.5 0.1')];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

function seed(): Map<string, Buffer> {
  return new Map([
    ['README.md', Buffer.from('# Project\n\nA small example project.\n\n## Getting started\n\nRun `npm install` and then `npm run dev`.\n')],
    ['docs/notes.md', Buffer.from('# Notes\n\n- First note\n- Second note\n')],
    ['public/logo.png', PIXEL],
    ['src/index.ts', Buffer.from("export const hello = (name: string) => `Hello, ${name}`;\n")],
    ['assets/font.bin', Buffer.from([0, 1, 2, 3, 0, 5])],
    ['docs/guide.pdf', tinyPdf()],
    // Se llama .pdf pero no lo es: se muestra como binario.
    ['docs/fake.pdf', Buffer.from('<html><script>alert(1)</script></html>')],
  ]);
}

const g = globalThis as unknown as { __crewFakeFiles?: Map<string, Map<string, Buffer>> };
const store = () => (g.__crewFakeFiles ??= new Map());

function fsOf(wsId: string): Map<string, Buffer> {
  let m = store().get(wsId);
  if (!m) {
    m = seed();
    store().set(wsId, m);
  }
  return m;
}

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

export function fakeListFiles(wsId: string): { files: string[]; more: number } {
  return { files: [...fsOf(wsId).keys()].sort(), more: 0 };
}

export function fakeReadFile(wsId: string, path: string): RepoFile {
  if (!isRepoPath(path)) throw new CrewError('invalid_input', 400);
  const buf = fsOf(wsId).get(path);
  if (!buf) throw new CrewError('file_not_found', 404);
  const media = mediaOf(path);
  if (media) {
    if (buf.length > (media.kind === 'pdf' ? FILE_LIMITS.pdf : FILE_LIMITS.image)) return { path, kind: 'too_large', size: buf.length, sha: '' };
    if (media.kind === 'pdf' && !looksLikePdf(buf)) return { path, kind: 'binary', size: buf.length, sha: '' };
    return { path, kind: media.kind, size: buf.length, sha: sha(buf), dataUrl: `data:${media.mime};base64,${buf.toString('base64')}` };
  }
  if (buf.includes(0)) return { path, kind: 'binary', size: buf.length, sha: '' };
  if (buf.length > FILE_LIMITS.text) return { path, kind: 'too_large', size: buf.length, sha: '' };
  return { path, kind: 'text', size: buf.length, sha: sha(buf), text: buf.toString('utf8') };
}

export function fakeWriteFile(wsId: string, path: string, content: string, base: string): { sha: string } {
  if (!isRepoPath(path)) throw new CrewError('invalid_input', 400);
  const files = fsOf(wsId);
  const cur = files.get(path);
  if (!cur || mediaOf(path) || cur.includes(0)) throw new CrewError('file_not_found', 404);
  if (sha(cur) !== base) throw new CrewError('file_changed', 409);
  const next = Buffer.from(content);
  files.set(path, next);
  return { sha: sha(next) };
}

/** Para los tests: otro "proceso" (el agente) cambia un archivo. */
export function fakeTouchFile(wsId: string, path: string, content: string): void {
  fsOf(wsId).set(path, Buffer.from(content));
}
