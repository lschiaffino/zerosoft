import { describe, expect, it } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import { getDb } from '@/lib/db';
import { createDocument, createLink, getDocument, listDocuments, updateDocument } from '@/lib/send/core';
import { searchSend } from '@/lib/send/search';
import { createSession, resolveLink, viewerState } from '@/lib/send/viewer';
import { openSendValue } from '@/lib/send/files';
import { cleanNotes, MAX_NOTES_CHARS, notesPreview, SendError, type SendActor } from '@/lib/send/types';
import migration from '@/lib/schema/migration-files/20261207_1425_send_document_notes';
import { makeUser } from './helpers';

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (err) {
    return err instanceof SendError ? err.code : 'other';
  }
  return null;
};

describe('Send: nota interna, reglas', () => {
  it('se limpia y tiene tope', () => {
    expect(cleanNotes('  Sent to Acme on Monday.   \r\n\r\n\r\n Follow up Friday  ')).toBe('Sent to Acme on Monday.\n\n Follow up Friday');
    expect(cleanNotes('   ')).toBe('');
    expect(cleanNotes(null)).toBe('');
    expect(cleanNotes('x'.repeat(MAX_NOTES_CHARS))).toHaveLength(MAX_NOTES_CHARS);
    expect(code(() => cleanNotes('x'.repeat(MAX_NOTES_CHARS + 1)))).toBe('notes_too_long');
  });

  it('la vista previa es la primera línea con texto, corta', () => {
    expect(notesPreview('')).toBe('');
    expect(notesPreview('\n\n  Pricing   v2 for Acme \nsecond line')).toBe('Pricing v2 for Acme');
    const long = notesPreview('word '.repeat(60), 40);
    expect(long.length).toBeLessThanOrEqual(40);
    expect(long.endsWith('…')).toBe(true);
  });

  it('la migración suma la columna y se puede correr dos veces', async () => {
    const client = createClient({ url: ':memory:' });
    await client.execute('CREATE TABLE send_documents (id TEXT PRIMARY KEY)');
    await client.execute("INSERT INTO send_documents (id) VALUES ('sd_1')");
    await migration.up(client as unknown as Client);
    await migration.up(client as unknown as Client);
    expect((await client.execute("SELECT notes FROM send_documents WHERE id = 'sd_1'")).rows[0].notes).toBe('');
  });
});

async function setup(label: string) {
  const owner = await makeUser(label);
  const actor: SendActor = { ws: owner.id, person: owner.id, admin: true, email: owner.email ?? '', name: 'Owner' };
  const doc = await createDocument(actor, `Pitch ${label}`);
  return { owner, actor, doc };
}

describe('Send: nota interna en la base', () => {
  it('se guarda, se lee y se borra; el título y quién lo ve no cambian', async () => {
    const { actor, doc } = await setup('notes-save');
    expect(doc.notes ?? '').toBe('');
    const saved = await updateDocument(actor, doc.id, { notes: '  Sent to Acme.\r\nWaiting on legal.  ' });
    expect(saved.notes).toBe('Sent to Acme.\nWaiting on legal.');
    const read = await getDocument(actor, doc.id);
    expect(read).toMatchObject({ notes: 'Sent to Acme.\nWaiting on legal.', title: doc.title, sharing: 'private' });
    // Cambiar el título no toca la nota.
    await updateDocument(actor, doc.id, { title: 'Pitch v2' });
    expect((await getDocument(actor, doc.id)).notes).toBe('Sent to Acme.\nWaiting on legal.');
    await updateDocument(actor, doc.id, { notes: '' });
    expect((await getDocument(actor, doc.id)).notes).toBe('');
  });

  it('demasiado larga no se guarda', async () => {
    const { actor, doc } = await setup('notes-long');
    await expect(updateDocument(actor, doc.id, { notes: 'x'.repeat(MAX_NOTES_CHARS + 1) })).rejects.toMatchObject({ code: 'notes_too_long' });
  });

  it('un member sin permiso para editar no la cambia', async () => {
    const { owner, actor, doc } = await setup('notes-member');
    await updateDocument(actor, doc.id, { sharing: 'workspace', notes: 'Owner note' });
    const member = await makeUser('notes-member-2');
    const other: SendActor = { ws: owner.id, person: member.id, admin: false, email: member.email ?? '', name: 'Member' };
    await expect(updateDocument(other, doc.id, { notes: 'Changed' })).rejects.toMatchObject({ code: 'forbidden' });
    // Pero la lee: el documento es del workspace.
    expect((await getDocument(other, doc.id)).notes).toBe('Owner note');
  });

  it('la lista muestra la primera línea y se busca por la nota, también en Cmd+K', async () => {
    const { actor, doc } = await setup('notes-search');
    const word = `zqx${Math.random().toString(36).slice(2, 8)}`;
    await updateDocument(actor, doc.id, { notes: `Sent to ${word} board\nsecond line` });
    const all = await listDocuments(actor);
    expect(all.find((d) => d.id === doc.id)?.notesPreview).toBe(`Sent to ${word} board`);
    expect((await listDocuments(actor, { q: word })).map((d) => d.id)).toEqual([doc.id]);
    expect((await searchSend(actor, word)).map((h) => h.id)).toEqual([doc.id]);
    // Otro workspace no la encuentra.
    const { actor: stranger } = await setup('notes-search-other');
    expect(await searchSend(stranger, word)).toEqual([]);
    expect(await listDocuments(stranger, { q: word })).toEqual([]);
  });

  it('nunca llega al visor público', async () => {
    const { actor, doc } = await setup('notes-viewer');
    const secret = `internal-${Math.random().toString(36).slice(2, 8)}`;
    await updateDocument(actor, doc.id, { notes: secret });
    const row = await createLink(actor, { documentId: doc.id }, { name: 'Acme' });
    const link = (await resolveLink(openSendValue(row.token_sealed)!))!;
    const { session } = await createSession(link);
    const state = await viewerState(link, session);
    expect(JSON.stringify(state)).not.toContain(secret);
    // Y la fila del documento sí la tiene: lo que la protege es el visor, no la base.
    const raw = (await getDb().prepare('SELECT notes FROM send_documents WHERE id = ?').get(doc.id)) as { notes: string };
    expect(raw.notes).toBe(secret);
  });
});
