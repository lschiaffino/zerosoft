import { describe, expect, it } from 'vitest';
import { createNotebook, deleteNotebook, listNotes, noteOwner, type NoteOwner } from '@/lib/notes';
import { DefaultNotebookError, getDefaultNotebookId, getNotePrefs, saveNotePrefs } from '@/lib/notes-prefs';
import { getNotesEmail, parseNotesAddress, processNotesInbound } from '@/lib/notes-email';
import { addMember, createTeam } from '@/lib/teams';
import { makeUser } from './helpers';

async function workspace(label: string) {
  const ownerUser = await makeUser(`${label}o`);
  const a = await makeUser(`${label}a`);
  const team = await createTeam(ownerUser.id, label);
  await addMember(team.id, a.id, 'member');
  const owner: NoteOwner = noteOwner(ownerUser);
  const asA: NoteOwner = { workspaceId: ownerUser.id, personId: a.id };
  return { owner, asA };
}

describe('libreta por defecto de Notes', () => {
  it('empieza sin libreta y se guarda por persona', async () => {
    const { owner, asA } = await workspace('dnb1');
    expect(await getDefaultNotebookId(owner)).toBeNull();
    const nb = await createNotebook(owner, 'Inbox');
    const prefs = await saveNotePrefs(owner, { defaultNotebookId: nb.id });
    expect(prefs.defaultNotebookId).toBe(nb.id);
    expect(await getDefaultNotebookId(asA)).toBeNull();
    // Cambiar otra preferencia no la pisa; null la saca.
    await saveNotePrefs(owner, { scratch: 'x' });
    expect(await getDefaultNotebookId(owner)).toBe(nb.id);
    expect((await saveNotePrefs(owner, { defaultNotebookId: null })).defaultNotebookId).toBeNull();
  });

  it('no acepta la libreta de otra persona', async () => {
    const { owner, asA } = await workspace('dnb2');
    const theirs = await createNotebook(asA, 'Privada');
    await expect(saveNotePrefs(owner, { defaultNotebookId: theirs.id })).rejects.toBeInstanceOf(DefaultNotebookError);
    await expect(saveNotePrefs(owner, { defaultNotebookId: 'nope' })).rejects.toBeInstanceOf(DefaultNotebookError);
    expect((await getNotePrefs(owner)).defaultNotebookId).toBeNull();
  });

  it('se borra con la libreta', async () => {
    const { owner } = await workspace('dnb3');
    const nb = await createNotebook(owner, 'Temporal');
    await saveNotePrefs(owner, { defaultNotebookId: nb.id });
    await deleteNotebook(owner, nb.id);
    expect(await getDefaultNotebookId(owner)).toBeNull();
  });

  it('las notas por email sin @libreta van a la libreta por defecto; con @libreta, a esa', async () => {
    process.env.CHAT_INBOUND_DOMAIN = 'in.zerosoft.test';
    const { owner } = await workspace('dnb4');
    const inbox = await createNotebook(owner, 'Inbox');
    const finance = await createNotebook(owner, 'Finanzas');
    await saveNotePrefs(owner, { defaultNotebookId: inbox.id });
    const { address } = await getNotesEmail(owner);
    const token = parseNotesAddress([address!], 'in.zerosoft.test')!;
    const base = { from: 'ana@cliente.test', text: 'hola', headers: {}, attachments: [], authentication: null };
    expect((await processNotesInbound(token, { ...base, emailId: `dnb4-a-${Date.now()}`, subject: 'Suelta' })).status).toBe('created');
    expect((await processNotesInbound(token, { ...base, emailId: `dnb4-b-${Date.now()}`, subject: 'Factura @Finanzas' })).status).toBe('created');
    expect((await listNotes(owner, { notebookId: inbox.id })).map((n) => n.title)).toEqual(['Suelta']);
    expect((await listNotes(owner, { notebookId: finance.id })).map((n) => n.title)).toEqual(['Factura']);
  });
});
