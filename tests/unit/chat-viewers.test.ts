import { describe, expect, it } from 'vitest';
import { getDb } from '@/lib/db';
import { inboxViewerScope, leaveViewer, linesViewerScope, listViewers, parseBeat, sortViewers, touchViewer, VIEWER_TTL_MS } from '@/lib/chat-viewers';
import { viewerNames } from '@/lib/chat-viewers-shared';
import { makeUser } from './helpers';

describe('chat viewers (detección de colisiones de Lines e Inbox)', () => {
  it('el scope de Lines va por workspace y por clave del mismo chat; sin clave, por chat', () => {
    expect(linesViewerScope('ws1', 'g|123@g.us', 'c1')).toBe('lines:ws1:g|123@g.us');
    expect(linesViewerScope('ws1', '', 'c1')).toBe('lines:ws1:c|c1');
    expect(linesViewerScope('ws2', 'g|123@g.us', 'c9')).not.toBe(linesViewerScope('ws1', 'g|123@g.us', 'c9'));
    expect(inboxViewerScope('t1')).toBe('inbox:t1');
  });

  it('solo typing: true cuenta como escribiendo', () => {
    expect(parseBeat({ typing: true })).toEqual({ typing: true });
    expect(parseBeat({ typing: 'true' })).toEqual({ typing: false });
    expect(parseBeat(null)).toEqual({ typing: false });
    expect(parseBeat('x')).toEqual({ typing: false });
  });

  it('primero quienes escriben, después por nombre', () => {
    const out = sortViewers([
      { id: '1', name: 'Bruno', typing: false },
      { id: '2', name: 'Carla', typing: true },
      { id: '3', name: 'Ana', typing: false },
    ]);
    expect(out.map((v) => v.id)).toEqual(['2', '3', '1']);
  });

  it('los nombres en una lista legible, a lo sumo tres y "N más"', () => {
    const more = (n: number) => `${n} more`;
    expect(viewerNames(['Ana'], 'en', more)).toBe('Ana');
    expect(viewerNames(['Ana', 'Bruno'], 'en', more)).toBe('Ana and Bruno');
    expect(viewerNames(['Ana', 'Bruno'], 'es', more)).toBe('Ana y Bruno');
    expect(viewerNames(['A', 'B', 'C', 'D', 'E'], 'en', more)).toBe('A, B, C, and 2 more');
  });

  it('marca, lista a los demás, vence sola y sale en el acto', async () => {
    const a = await makeUser('viewers-a');
    const b = await makeUser('viewers-b');
    const c = await makeUser('viewers-c');
    const scope = `lines:test:${crypto.randomUUID()}`;
    const t0 = Date.now();
    await touchViewer(scope, a.id, false, t0);
    await touchViewer(scope, b.id, true, t0);
    await touchViewer(scope, c.id, false, t0);

    const seen = await listViewers(scope, a.id, undefined, t0 + 1000);
    expect(seen.map((v) => v.id)).toEqual([b.id, c.id]);
    expect(seen[0].typing).toBe(true);
    expect(seen.every((v) => v.name.length > 0)).toBe(true);
    // Nunca la persona que pregunta.
    expect(seen.some((v) => v.id === a.id)).toBe(false);

    // Quien ya no tiene acceso no aparece.
    expect((await listViewers(scope, a.id, (id) => id !== c.id, t0 + 1000)).map((v) => v.id)).toEqual([b.id]);

    // Un latido nuevo sin escribir apaga "escribiendo".
    await touchViewer(scope, b.id, false, t0 + 2000);
    expect((await listViewers(scope, a.id, undefined, t0 + 2500)).find((v) => v.id === b.id)?.typing).toBe(false);

    // Salir lo saca en el acto; sin latidos, la marca vence sola.
    await leaveViewer(scope, c.id);
    expect((await listViewers(scope, a.id, undefined, t0 + 3000)).map((v) => v.id)).toEqual([b.id]);
    expect(await listViewers(scope, a.id, undefined, t0 + 2000 + VIEWER_TTL_MS + 1)).toEqual([]);

    // Otro chat no se mezcla.
    expect(await listViewers(`${scope}-otro`, a.id, undefined, t0 + 1000)).toEqual([]);
    await getDb().prepare('DELETE FROM chat_viewers WHERE scope = ?').run(scope);
  });
});
