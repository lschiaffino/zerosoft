/**
 * Lines e Inbox sin conexión: un archivo mandado sin red queda en la cola como un texto. El archivo se guarda en el
 * navegador (lib/offline-files.ts, acá en memoria), la entrada sobrevive a recargar, y al volver la red se sube y sale
 * en orden, con su clientId, una vez.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { unsentStore } from '@/lib/optimistic-send';

const saved = new Map<string, { owner: string; blob: Blob; name: string }>();
vi.mock('@/lib/offline-files', () => ({
  OUTBOX_FILES_DB: 'zs-outbox-files',
  storeOutboxFile: async (clientId: string, owner: string, blob: Blob, name: string) => {
    saved.set(clientId, { owner, blob, name });
    return true;
  },
  loadOutboxFile: async (clientId: string, owner: string) => {
    const row = saved.get(clientId);
    return row && row.owner === owner ? new File([row.blob], row.name, { type: row.blob.type }) : null;
  },
  dropOutboxFile: async (clientId: string) => void saved.delete(clientId),
}));

const uploads: string[] = [];
vi.mock('@/components/groups/wa/attachments', () => ({
  uploadWithProgress: (file: File) => {
    uploads.push(file.name);
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return { done: Promise.reject(new Error('network')), abort: () => {} };
    return { done: Promise.resolve({ url: `/api/files/${file.name}`, mimetype: file.type, filename: file.name, size: file.size }), abort: () => {} };
  },
}));

function memoryStorage() {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k), data };
}

function fakeLocks() {
  const tails = new Map<string, Promise<unknown>>();
  return {
    request(name: string, fn: () => Promise<unknown>) {
      const prev = tails.get(name) ?? Promise.resolve();
      const run = prev.then(fn, fn);
      tails.set(name, run.catch(() => undefined));
      return run;
    },
  };
}

let net = { onLine: true, locks: fakeLocks() as unknown };

function setup() {
  const storage = memoryStorage();
  vi.stubGlobal('localStorage', storage);
  vi.stubGlobal('sessionStorage', memoryStorage());
  net = { onLine: true, locks: fakeLocks() };
  vi.stubGlobal('navigator', net);
  return storage;
}

afterEach(() => {
  vi.unstubAllGlobals();
  saved.clear();
  uploads.length = 0;
});

describe('cola sin conexión: archivos', () => {
  it('un archivo guardado en el navegador sigue en cola después de recargar; uno que solo estaba en la pestaña no', () => {
    setup();
    const tab = unsentStore<string>('zs:test-files-1', { persist: 'local' });
    tab.setOwner('persona-a');
    const kept = tab.add({ chatId: 'c1', body: 'foto', replyToId: null, media: { kind: 'image', name: 'a.png', type: 'image/png', size: 10, stored: true } }, 'queued');
    tab.add({ chatId: 'c1', body: 'otra', replyToId: null, media: { kind: 'image', name: 'b.png', type: 'image/png', size: 10 } }, 'queued');
    const after = unsentStore<string>('zs:test-files-1', { persist: 'local' });
    after.setOwner('persona-a');
    expect(after.list('c1').map((u) => [u.clientId, u.status, u.media?.stored])).toEqual([[kept.clientId, 'queued', true]]);
  });

  it('Lines: sin red no sube ni manda; al volver la red sube el archivo y sale antes que el texto escrito después', async () => {
    setup();
    const calls: Array<{ body: string; clientId: string; media: { url: string } | null }> = [];
    vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
      const b = JSON.parse(init.body) as { body: string; clientId: string; media: { url: string } | null };
      calls.push(b);
      return { ok: true, json: async () => ({ id: `m-${b.clientId}`, status: 'sent', meta: { cid: b.clientId } }) };
    });
    const { unsentLines, sendLinesMedia, sendLinesText, linesOutbox } = await import('@/components/groups/optimistic');
    unsentLines.setOwner('persona-a');
    net.onLine = false;
    const file = new File(['x'], 'foto.png', { type: 'image/png' });
    const cid = sendLinesMedia({ chatId: 'chat-f', body: 'pie', replyToId: null, file, media: { kind: 'image', name: 'foto.png', type: 'image/png', size: 1 } });
    const text = unsentLines.add({ chatId: 'chat-f', body: 'después', replyToId: null });
    await sendLinesText(text.clientId);
    expect(unsentLines.list('chat-f').map((u) => [u.body, u.status])).toEqual([
      ['pie', 'queued'],
      ['después', 'queued'],
    ]);
    expect(unsentLines.get(cid)?.media?.stored).toBe(true);
    await vi.waitFor(() => expect(saved.has(cid)).toBe(true));
    expect(uploads).toEqual([]);
    expect(calls).toEqual([]);

    net.onLine = true;
    await linesOutbox.flush();
    await vi.waitFor(() => expect(calls.map((c) => c.body)).toEqual(['pie', 'después']));
    expect(calls[0].clientId).toBe(cid);
    expect(calls[0].media?.url).toBe('/api/files/foto.png');
    expect(unsentLines.list('chat-f')).toEqual([]);
    // Ya salió: el archivo guardado se borra.
    await vi.waitFor(() => expect(saved.has(cid)).toBe(false));
  });

  it('Lines: después de recargar, el archivo en cola se lee de lo guardado en el navegador y sale', async () => {
    const storage = setup();
    saved.set('restoredfile1234', { owner: 'persona-a', blob: new Blob(['y'], { type: 'application/pdf' }), name: 'doc.pdf' });
    storage.setItem(
      'zs:lines-unsent',
      JSON.stringify([{ clientId: 'restoredfile1234', owner: 'persona-a', chatId: 'chat-r', body: '', replyToId: null, status: 'queued', error: '', createdAt: new Date().toISOString(), media: { kind: 'document', name: 'doc.pdf', type: 'application/pdf', size: 1, stored: true } }]),
    );
    vi.resetModules();
    const calls: Array<{ clientId: string; media: { url: string } | null }> = [];
    vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
      const b = JSON.parse(init.body) as { clientId: string; media: { url: string } | null };
      calls.push(b);
      return { ok: true, json: async () => ({ id: `m-${b.clientId}`, status: 'sent', meta: { cid: b.clientId } }) };
    });
    const { unsentLines, linesOutbox } = await import('@/components/groups/optimistic');
    unsentLines.setOwner('persona-a');
    expect(unsentLines.queued('chat-r').map((u) => u.clientId)).toEqual(['restoredfile1234']);
    await linesOutbox.flush();
    await vi.waitFor(() => expect(calls.map((c) => c.clientId)).toEqual(['restoredfile1234']));
    expect(uploads).toEqual(['doc.pdf']);
    expect(calls[0].media?.url).toBe('/api/files/doc.pdf');
  });

  it('Lines: el archivo de otra persona no se lee ni se manda (queda como no enviado)', async () => {
    const storage = setup();
    saved.set('otherpersonfile1', { owner: 'persona-b', blob: new Blob(['z']), name: 'x.bin' });
    storage.setItem(
      'zs:lines-unsent',
      JSON.stringify([{ clientId: 'otherpersonfile1', owner: 'persona-a', chatId: 'chat-o', body: '', replyToId: null, status: 'queued', error: '', createdAt: new Date().toISOString(), media: { kind: 'document', name: 'x.bin', type: '', size: 1, stored: true } }]),
    );
    vi.resetModules();
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const { unsentLines, linesOutbox } = await import('@/components/groups/optimistic');
    unsentLines.setOwner('persona-a');
    await linesOutbox.flush();
    await vi.waitFor(() => expect(unsentLines.get('otherpersonfile1')?.status).toBe('failed'));
    expect(unsentLines.get('otherpersonfile1')?.error).toBe('offline_file_lost');
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
