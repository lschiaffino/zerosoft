import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { SessionUser } from '@/lib/session';
import { createConnection } from '@/lib/fleet/core';
import { LIMITS, cleanNotes, followUpPrompt, noteKey, rangeCode, type DiffNote } from '@/lib/crew/types';
import { createTask, followUpTask, settleTask, startTask } from '@/lib/crew/core';
import { crewActorOf } from '@/lib/crew/http';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
// La ruta arranca la VM con after(); fuera de un pedido de Next se corre en el momento.
vi.mock('next/server', async (orig) => ({ ...((await orig()) as object), after: (fn: () => unknown) => void fn() }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));

beforeEach(() => {
  vi.stubEnv('FLEET_FAKE', '1');
  vi.stubEnv('CREW_RUNNER_FAKE', '1');
});
afterEach(() => vi.unstubAllEnvs());

async function finish(id: string) {
  for (let i = 0; i < 40; i += 1) {
    if (await settleTask(id)) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('no terminó');
}

const note = (over: Partial<DiffNote> = {}): DiffNote => ({ path: 'README.md', kind: 'add', line: 3, code: 'Run npm test.', text: 'Say which Node version.', ...over });

describe('Crew notas en el diff: reglas puras', () => {
  it('una nota por línea: el lado borrado y el nuevo son líneas distintas', () => {
    expect(noteKey(note())).toBe(noteKey(note({ kind: 'ctx' })));
    expect(noteKey(note())).not.toBe(noteKey(note({ kind: 'del' })));
    expect(noteKey(note())).not.toBe(noteKey(note({ path: 'b.md' })));
  });

  it('limpia lo que manda el navegador: vacías, repetidas, largas y en orden', () => {
    const clean = cleanNotes([
      note({ path: 'z.ts', line: 1, text: 'last file' }),
      note({ line: 9, text: '   ' }),
      note({ line: 0, text: 'no line' }),
      note({ line: 5, text: 'first' }),
      note({ line: 5, text: 'second wins' }),
      note({ line: 2, kind: 'weird' as DiffNote['kind'], text: 'x'.repeat(LIMITS.note + 10), code: `${'c'.repeat(LIMITS.noteCode + 10)}` }),
    ]);
    expect(clean.map((n) => [n.path, n.line, n.text.slice(0, 11)])).toEqual([
      ['README.md', 2, 'xxxxxxxxxxx'],
      ['README.md', 5, 'second wins'],
      ['z.ts', 1, 'last file'],
    ]);
    expect(clean[0].kind).toBe('ctx');
    expect(clean[0].text).toHaveLength(LIMITS.note);
    expect(clean[0].code).toHaveLength(LIMITS.noteCode);
    expect(cleanNotes(Array.from({ length: LIMITS.notes + 5 }, (_, i) => note({ line: i + 1 })))).toHaveLength(LIMITS.notes);
  });

  it('arma el pedido con archivo, línea, código y la nota', () => {
    expect(followUpPrompt('  Just this  ', [])).toBe('Just this');
    const p = followUpPrompt('Tidy the README', [note(), note({ kind: 'del', line: 7, code: 'old', text: 'Keep this line\nplease' })]);
    expect(p.startsWith('Tidy the README\n\nAlso address these review notes')).toBe(true);
    expect(p).toContain('1. README.md, added line 3:\n   > Run npm test.\n   Say which Node version.');
    expect(p).toContain('2. README.md, removed line 7 (old numbering):\n   > old\n   Keep this line\n   please');
    // Solo notas, sin texto: el pedido son las notas.
    expect(followUpPrompt('', [note({ kind: 'ctx', code: '' })])).toBe(
      'Address these review notes on the current diff. Each one points at a line or a range of lines of the changes:\n1. README.md, line 3:\n   Say which Node version.',
    );
  });

  it('una nota sobre un rango: limpia el comienzo, recorta el código y lo ordena por la primera línea', () => {
    const lines = Array.from({ length: LIMITS.noteRange + 5 }, (_, i) => ({ kind: 'add' as const, text: `line ${i}${' '.repeat(3)}` }));
    const code = rangeCode(lines);
    expect(code.split('\n')).toHaveLength(LIMITS.noteRange);
    expect(code.split('\n')[0]).toBe('+line 0');
    expect(rangeCode([{ kind: 'del', text: 'x'.repeat(LIMITS.noteCode + 50) }, { kind: 'ctx', text: 'y' }])).toBe(`-${'x'.repeat(LIMITS.noteCode)}\n y`);
    const clean = cleanNotes([
      note({ line: 8, text: 'single after' }),
      note({ line: 12, from: { kind: 'del', line: 4 }, code: '-old\n+new', text: 'range' }),
      // Un rango de una línea es una nota común; un comienzo raro se descarta.
      note({ line: 20, from: { kind: 'add', line: 20 }, code: 'only', text: 'one line' }),
      note({ line: 30, from: { kind: 'add', line: -2 }, text: 'bad from' }),
      note({ line: 40, from: { kind: 'zzz' as DiffNote['kind'], line: 38 }, code: Array.from({ length: 50 }, () => '+z').join('\n'), text: 'long' }),
    ]);
    expect(clean.map((n) => n.text)).toEqual(['range', 'single after', 'one line', 'bad from', 'long']);
    expect(clean[0].from).toEqual({ kind: 'del', line: 4 });
    expect(clean[0].code).toBe('-old\n+new');
    expect(clean[2].from).toBeUndefined();
    expect(clean[3].from).toBeUndefined();
    expect(clean[4].from).toEqual({ kind: 'ctx', line: 38 });
    expect(clean[4].code.split('\n')).toHaveLength(LIMITS.noteRange);
    // Las dos notas terminan en líneas distintas: no se pisan aunque los rangos se crucen.
    expect(cleanNotes([note({ line: 6, from: { kind: 'add', line: 2 } }), note({ line: 5, from: { kind: 'add', line: 1 } })])).toHaveLength(2);
  });

  it('el pedido dice dónde empieza y termina el rango y lleva cada línea con su marca', () => {
    const p = followUpPrompt('', [note({ line: 6, from: { kind: 'del', line: 4 }, code: '-old one\n+new one\n ', text: 'Merge these' })]);
    expect(p).toContain('1. README.md, from removed line 4 (old numbering) to added line 6:\n   > -old one\n   > +new one\n   >  \n   Merge these');
  });
});

describe('Crew notas en el diff: seguimiento', () => {
  it('las notas viajan en el pedido del seguimiento, también sin texto', async () => {
    const w = await workspaceWithMember('crew-notes');
    const actor = crewActorOf(asOwner(w.owner));
    await createConnection(actor, { kind: 'github', token: 'fake-crew-n1', repos: ['acme/web'] });
    const task = await createTask(actor, { repo: 'acme/web', prompt: 'Add a getting started section', title: 'Docs' });
    await startTask(task.id);
    await finish(task.id);

    const next = await followUpTask(actor, task.id, { prompt: '', notes: [note()] });
    expect(next.round).toBe(1);
    expect(next.currentPrompt).toContain('README.md, added line 3');
    expect(next.currentPrompt).toContain('Say which Node version.');
    await startTask(task.id);
    await finish(task.id);

    // Si las notas no entran en un pedido, se avisa en vez de cortarlas.
    const many = Array.from({ length: LIMITS.notes }, (_, i) => note({ line: i + 1, text: 'n'.repeat(LIMITS.note) }));
    await expect(followUpTask(actor, task.id, { prompt: 'x', notes: many })).rejects.toThrow('notes_too_long');
    await expect(followUpTask(actor, task.id, { prompt: ' ', notes: [note({ text: ' ' })] })).rejects.toThrow('prompt_required');
  });

  it('la ruta acepta notas sin texto, rechaza un pedido vacío y no deja a otra persona', async () => {
    const w = await workspaceWithMember('crew-notes-route');
    const owner = crewActorOf(asOwner(w.owner));
    await createConnection(owner, { kind: 'github', token: 'fake-crew-n2', repos: ['acme/web'] });
    const task = await createTask(owner, { repo: 'acme/web', prompt: 'Add a section', title: 'Docs' });
    await startTask(task.id);
    await finish(task.id);
    const route = await import('@/lib/routes/crew/tasks/[id]/follow-up/route');
    const post = (body: unknown) =>
      route.POST(new NextRequest(`http://localhost/api/crew/tasks/${task.id}/follow-up`, { method: 'POST', body: JSON.stringify(body) }), {
        params: Promise.resolve({ id: task.id }),
      });

    session.user = asMember(w.owner, w.member);
    expect((await post({ notes: [note()] })).status).toBe(404);
    session.user = asOwner(w.owner);
    expect((await post({ prompt: '' })).status).toBe(400);
    expect((await post({ notes: [{ ...note(), line: 0 }] })).status).toBe(400);
    const ok = await post({ notes: [note()] });
    expect(ok.status).toBe(200);
    const { task: next } = (await ok.json()) as { task: { currentPrompt: string } };
    expect(next.currentPrompt).toContain('Say which Node version.');
  });
});
