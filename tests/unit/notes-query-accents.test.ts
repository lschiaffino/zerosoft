import { beforeEach, describe, expect, it } from 'vitest';
import { createNote, createNotebook, listNotes, setNotesFtsOverride, type NoteOwner } from '@/lib/notes';
import { caseInsensitiveGlob } from '@/lib/notes-query';
import { makeUser } from './helpers';

beforeEach(() => setNotesFtsOverride(null));

describe('notes: intitle: y notebook: sin distinguir mayúsculas con acentos', () => {
  it('arma un GLOB que no distingue mayúsculas en cualquier letra', () => {
    expect(caseInsensitiveGlob('áb')).toBe('[áÁ][bB]');
    expect(caseInsensitiveGlob('Ñ1')).toBe('[ñÑ]1');
    // Los comodines de GLOB quedan literales.
    expect(caseInsensitiveGlob('a*?[')).toBe('[aA][*][?][[]');
    // Letras cuyo cambio de caso no es de un solo carácter quedan tal cual.
    expect(caseInsensitiveGlob('ß')).toBe('ß');
  });

  it('encuentra títulos y libretas que empiezan con mayúscula acentuada', async () => {
    const user = await makeUser('acentos');
    const me: NoteOwner = { workspaceId: user.id, personId: user.id };
    const other = await makeUser('acentos-otro');
    const them: NoteOwner = { workspaceId: user.id, personId: other.id };
    const area = await createNotebook(me, 'Área legal');
    const a = await createNote(me, { title: 'Índice de contratos', notebook_id: area.id });
    const b = await createNote(me, { title: 'ÉXITO del trimestre' });
    await createNote(me, { title: 'Otra cosa' });
    // Lo de otra persona del workspace no aparece.
    const theirs = await createNotebook(them, 'Área legal');
    await createNote(them, { title: 'Índice ajeno', notebook_id: theirs.id });

    setNotesFtsOverride(false);
    const ids = async (q: string) => (await listNotes(me, { q })).map((n) => n.id).sort();
    expect(await ids('intitle:índice')).toEqual([a.id]);
    expect(await ids('intitle:éxito')).toEqual([b.id]);
    expect(await ids('intitle:ÍNDICE')).toEqual([a.id]);
    expect(await ids('notebook:"área legal"')).toEqual([a.id]);
    expect(await ids('notebook:"ÁREA LEGAL"')).toEqual([a.id]);
    expect(await ids('-notebook:"área legal"')).not.toContain(a.id);
    // Lo que ya andaba sigue andando.
    expect(await ids('intitle:contratos')).toEqual([a.id]);
    expect(await ids('intitle:ce')).toEqual([a.id]);
  });
});
