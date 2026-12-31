import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync, spawnSync } from 'child_process';
import { createHash } from 'crypto';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync, mkdirSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { NextRequest } from 'next/server';
import type { SessionUser } from '@/lib/session';
import { createConnection } from '@/lib/fleet/core';
import { crewActorOf } from '@/lib/crew/http';
import { createWorkspace, startWorkspace } from '@/lib/crew/workspaces';
import { FILE_LIMITS, FILES_SCRIPT, imageMime, isMarkdownPath, isRepoPath, looksLikePdf, mediaOf } from '@/lib/crew/files';
import { fakeTouchFile } from '@/lib/crew/files-fake';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));

beforeEach(() => {
  vi.stubEnv('FLEET_FAKE', '1');
  vi.stubEnv('CREW_RUNNER_FAKE', '1');
});
afterEach(() => {
  vi.unstubAllEnvs();
  session.user = null;
});

const sha = (s: string) => createHash('sha256').update(s).digest('hex');

describe('Crew: caminos de archivos del repo', () => {
  it('solo caminos relativos, sin .. ni .git ni caracteres raros', () => {
    for (const ok of ['README.md', 'src/a.ts', '.github/workflows/ci.yml', 'docs/x y.md']) expect(isRepoPath(ok)).toBe(true);
    for (const bad of ['', '/etc/passwd', '../x', 'a/../../x', 'a//b', './a', '.git/config', 'a\\b', 'a\u0000b', 'x'.repeat(401)]) expect(isRepoPath(bad)).toBe(false);
    expect(imageMime('public/logo.PNG')).toBe('image/png');
    expect(imageMime('a.svg')).toBe('image/svg+xml');
    expect(imageMime('a.ts')).toBeNull();
    expect(isMarkdownPath('docs/notes.md')).toBe(true);
    expect(mediaOf('docs/Guide.PDF')).toEqual({ kind: 'pdf', mime: 'application/pdf' });
    expect(mediaOf('a.png')).toEqual({ kind: 'image', mime: 'image/png' });
    expect(mediaOf('a.ts')).toBeNull();
    expect(looksLikePdf(new TextEncoder().encode('%PDF-1.7\n...'))).toBe(true);
    expect(looksLikePdf(new TextEncoder().encode('<html><script>x</script>'))).toBe(false);
  });
});

describe('Crew: el script de archivos en la VM', () => {
  let repo = '';
  let outside = '';
  const run = (env: Record<string, string>) => spawnSync(process.execPath, ['-e', FILES_SCRIPT], { cwd: repo, env: { ...process.env, ...env }, encoding: 'utf8' });

  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), 'crew-files-'));
    outside = mkdtempSync(join(tmpdir(), 'crew-out-'));
    execFileSync('git', ['init', '-q'], { cwd: repo });
    writeFileSync(join(repo, 'README.md'), '# Hi\n');
    mkdirSync(join(repo, 'src'));
    writeFileSync(join(repo, 'src', 'a.ts'), 'export {};\n');
    writeFileSync(join(repo, '.gitignore'), 'secret.env\n');
    writeFileSync(join(repo, 'secret.env'), 'X=1\n');
    writeFileSync(join(outside, 'target.txt'), 'outside\n');
    symlinkSync(join(outside, 'target.txt'), join(repo, 'escape.txt'));
  });
  afterEach(() => {
    rmSync(repo, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  });

  it('lista sin los ignorados, lee texto con su hash y no sale del repo por un enlace', () => {
    const list = JSON.parse(run({ CREW_FILES_OP: 'list' }).stdout) as { files: string[] };
    expect(list.files).toEqual(expect.arrayContaining(['README.md', 'src/a.ts', '.gitignore']));
    expect(list.files).not.toContain('secret.env');
    const read = JSON.parse(run({ CREW_FILES_OP: 'read', CREW_FILE: 'README.md' }).stdout) as { kind: string; text: string; sha: string };
    expect(read).toMatchObject({ kind: 'text', text: '# Hi\n', sha: sha('# Hi\n') });
    // Un enlace simbólico que apunta afuera del repo: no se lee.
    expect(run({ CREW_FILES_OP: 'read', CREW_FILE: 'escape.txt' }).status).toBe(4);
    expect(run({ CREW_FILES_OP: 'read', CREW_FILE: '../x' }).status).toBe(4);
    expect(run({ CREW_FILES_OP: 'read', CREW_FILE: 'nope.md' }).status).toBe(5);
  });

  it('guarda solo si nadie lo cambió, nunca a través de un enlace', () => {
    const src = join(repo, '..', `src-${Date.now()}.tmp`);
    writeFileSync(src, '# Hello\n');
    // Con otro hash (el agente lo cambió): 3 y no se pisa.
    expect(run({ CREW_FILES_OP: 'write', CREW_FILE: 'README.md', CREW_BASE: sha('otra cosa'), CREW_SRC: src }).status).toBe(3);
    expect(readFileSync(join(repo, 'README.md'), 'utf8')).toBe('# Hi\n');
    writeFileSync(src, '# Hello\n');
    const ok = run({ CREW_FILES_OP: 'write', CREW_FILE: 'README.md', CREW_BASE: sha('# Hi\n'), CREW_SRC: src });
    expect(ok.status).toBe(0);
    expect(JSON.parse(ok.stdout)).toEqual({ sha: sha('# Hello\n') });
    expect(readFileSync(join(repo, 'README.md'), 'utf8')).toBe('# Hello\n');
    writeFileSync(src, 'pwned\n');
    expect(run({ CREW_FILES_OP: 'write', CREW_FILE: 'escape.txt', CREW_BASE: sha('outside\n'), CREW_SRC: src }).status).toBe(4);
    expect(readFileSync(join(outside, 'target.txt'), 'utf8')).toBe('outside\n');
    rmSync(src, { force: true });
  });

  it('un PDF va en base64 solo si es un PDF de verdad y no pasa el tope', () => {
    writeFileSync(join(repo, 'guide.pdf'), '%PDF-1.4\n%fake body\n%%EOF\n');
    writeFileSync(join(repo, 'trap.pdf'), '<html><script>alert(1)</script></html>');
    writeFileSync(join(repo, 'big.pdf'), Buffer.alloc(FILE_LIMITS.pdf + 1, 0x25));
    const pdf = JSON.parse(run({ CREW_FILES_OP: 'read', CREW_FILE: 'guide.pdf', CREW_MEDIA: 'pdf' }).stdout) as { kind: string; b64: string; sha: string };
    expect(pdf.kind).toBe('pdf');
    expect(Buffer.from(pdf.b64, 'base64').toString()).toMatch(/^%PDF-1\.4/);
    expect(pdf.sha).toBe(sha('%PDF-1.4\n%fake body\n%%EOF\n'));
    expect(JSON.parse(run({ CREW_FILES_OP: 'read', CREW_FILE: 'trap.pdf', CREW_MEDIA: 'pdf' }).stdout)).toEqual({ kind: 'binary', size: 38, sha: '' });
    expect(JSON.parse(run({ CREW_FILES_OP: 'read', CREW_FILE: 'big.pdf', CREW_MEDIA: 'pdf' }).stdout)).toMatchObject({ kind: 'too_large' });
    // Un enlace con nombre .pdf que apunta afuera tampoco se lee.
    symlinkSync(join(outside, 'target.txt'), join(repo, 'out.pdf'));
    expect(run({ CREW_FILES_OP: 'read', CREW_FILE: 'out.pdf', CREW_MEDIA: 'pdf' }).status).toBe(4);
  });
});

describe('Crew: la API de archivos', () => {
  it('sin sesión 401, otro workspace o un compañero 404; la dueña lista, lee, guarda y no pisa cambios del agente', async () => {
    const w = await workspaceWithMember('crew-files-api');
    const member = crewActorOf(asMember(w.owner, w.member));
    await createConnection(member, { kind: 'github', token: 'fake-crew-files', repos: ['acme/web'] });
    const ws = await createWorkspace(member, { repo: 'acme/web' });
    await startWorkspace(ws.id);
    const route = await import('@/lib/routes/crew/workspaces/[id]/files/route');
    const params = { params: Promise.resolve({ id: ws.id }) };
    const get = (q = '') => route.GET(new NextRequest(`http://localhost/api/crew/workspaces/${ws.id}/files${q}`), params);
    const put = (body: unknown) => route.PUT(new NextRequest(`http://localhost/api/crew/workspaces/${ws.id}/files`, { method: 'PUT', body: JSON.stringify(body) }), params);

    session.user = null;
    expect((await get()).status).toBe(401);
    session.user = asOwner(w.stranger);
    expect((await get()).status).toBe(404);
    session.user = asMember(w.owner, w.friend);
    expect((await get('?path=README.md')).status).toBe(404);
    expect((await put({ path: 'README.md', content: 'x', base: 'a'.repeat(64) })).status).toBe(404);

    session.user = asMember(w.owner, w.member);
    const list = (await (await get()).json()) as { files: string[] };
    expect(list.files).toContain('README.md');
    expect((await get('?path=../etc/passwd')).status).toBe(400);
    const img = (await (await get('?path=public/logo.png')).json()) as { file: { kind: string; dataUrl: string } };
    expect(img.file.kind).toBe('image');
    expect(img.file.dataUrl).toMatch(/^data:image\/png;base64,/);
    expect(((await (await get('?path=assets/font.bin')).json()) as { file: { kind: string } }).file.kind).toBe('binary');
    const pdf = (await (await get('?path=docs/guide.pdf')).json()) as { file: { kind: string; dataUrl: string } };
    expect(pdf.file.kind).toBe('pdf');
    expect(pdf.file.dataUrl).toMatch(/^data:application\/pdf;base64,/);
    expect(atob(pdf.file.dataUrl.split(',')[1]!)).toMatch(/^%PDF-/);
    // Se llama .pdf pero es HTML: binario, sin contenido.
    const trap = ((await (await get('?path=docs/fake.pdf')).json()) as { file: { kind: string; dataUrl?: string } }).file;
    expect(trap.kind).toBe('binary');
    expect(trap.dataUrl).toBeUndefined();

    const read = (await (await get('?path=README.md')).json()) as { file: { text: string; sha: string } };
    const saved = await put({ path: 'README.md', content: `${read.file.text}More.\n`, base: read.file.sha });
    expect(saved.status).toBe(200);
    // Lo abierto antes ya no vale: el archivo cambió.
    expect((await put({ path: 'README.md', content: 'old', base: read.file.sha })).status).toBe(409);
    // El agente lo cambia mientras lo tenés abierto: 409.
    const now = (await (await get('?path=README.md')).json()) as { file: { sha: string } };
    fakeTouchFile(ws.id, 'README.md', 'agent edit\n');
    const clash = await put({ path: 'README.md', content: 'mine', base: now.file.sha });
    expect(clash.status).toBe(409);
    expect(((await clash.json()) as { error: string }).error).toBe('file_changed');
    // Solo archivos de texto que ya existen.
    expect((await put({ path: 'public/logo.png', content: 'x', base: 'a'.repeat(64) })).status).toBe(404);
    expect((await put({ path: 'docs/guide.pdf', content: 'x', base: 'a'.repeat(64) })).status).toBe(404);
    expect((await put({ path: 'new.md', content: 'x', base: 'a'.repeat(64) })).status).toBe(404);
  });
});
