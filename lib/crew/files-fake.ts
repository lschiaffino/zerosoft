/**
 * Crew: los archivos del repo de un workspace con el corredor de prueba (en memoria, por workspace). Server-only.
 */
import { createHash } from 'crypto';
import { CrewError } from './types';
import { FILE_LIMITS, imageMime, isRepoPath, type RepoFile } from './files';

// Un PNG de 1×1 (un punto gris).
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgAAAAAgAB4iG8MwAAAABJRU5ErkJggg==', 'base64');

function seed(): Map<string, Buffer> {
  return new Map([
    ['README.md', Buffer.from('# Project\n\nA small example project.\n\n## Getting started\n\nRun `npm install` and then `npm run dev`.\n')],
    ['docs/notes.md', Buffer.from('# Notes\n\n- First note\n- Second note\n')],
    ['public/logo.png', PIXEL],
    ['src/index.ts', Buffer.from("export const hello = (name: string) => `Hello, ${name}`;\n")],
    ['assets/font.bin', Buffer.from([0, 1, 2, 3, 0, 5])],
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
  const mime = imageMime(path);
  if (mime) return { path, kind: 'image', size: buf.length, sha: sha(buf), dataUrl: `data:${mime};base64,${buf.toString('base64')}` };
  if (buf.includes(0)) return { path, kind: 'binary', size: buf.length, sha: '' };
  if (buf.length > FILE_LIMITS.text) return { path, kind: 'too_large', size: buf.length, sha: '' };
  return { path, kind: 'text', size: buf.length, sha: sha(buf), text: buf.toString('utf8') };
}

export function fakeWriteFile(wsId: string, path: string, content: string, base: string): { sha: string } {
  if (!isRepoPath(path)) throw new CrewError('invalid_input', 400);
  const files = fsOf(wsId);
  const cur = files.get(path);
  if (!cur || imageMime(path) || cur.includes(0)) throw new CrewError('file_not_found', 404);
  if (sha(cur) !== base) throw new CrewError('file_changed', 409);
  const next = Buffer.from(content);
  files.set(path, next);
  return { sha: sha(next) };
}

/** Para los tests: otro "proceso" (el agente) cambia un archivo. */
export function fakeTouchFile(wsId: string, path: string, content: string): void {
  fsOf(wsId).set(path, Buffer.from(content));
}
