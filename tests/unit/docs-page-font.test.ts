import { describe, expect, it } from 'vitest';
import { createDocPage, getDocPage, updateDocPage } from '@/lib/docs';
import { docPageUpdateSchema } from '@/lib/docs-schema';
import { docsPageFont } from '@/lib/docs-types';
import { makeUser } from './helpers';

describe('Docs: tipografía de la página', () => {
  it('una página nueva usa la de siempre; serif y mono se guardan y volver a la de siempre la limpia', async () => {
    const owner = await makeUser('pagefont');
    const page = await createDocPage(owner.id, { title: 'Letra' });
    expect((await getDocPage(owner.id, page.id))!.font).toBe('default');
    await updateDocPage(owner.id, page.id, { font: 'serif' }, { actorId: owner.id });
    expect((await getDocPage(owner.id, page.id))!.font).toBe('serif');
    await updateDocPage(owner.id, page.id, { font: 'mono' }, { actorId: owner.id });
    expect((await getDocPage(owner.id, page.id))!.font).toBe('mono');
    // Cambiar otra cosa no la toca.
    await updateDocPage(owner.id, page.id, { title: 'Letra 2' }, { actorId: owner.id });
    expect((await getDocPage(owner.id, page.id))!.font).toBe('mono');
    await updateDocPage(owner.id, page.id, { font: 'default' }, { actorId: owner.id });
    expect((await getDocPage(owner.id, page.id))!.font).toBe('default');
  });

  it('un valor desconocido no pasa el esquema, y lo guardado raro se lee como la de siempre', () => {
    expect(docPageUpdateSchema.safeParse({ font: 'serif' }).success).toBe(true);
    expect(docPageUpdateSchema.safeParse({ font: 'comic' }).success).toBe(false);
    expect(docsPageFont('comic')).toBe('default');
    expect(docsPageFont(null)).toBe('default');
    expect(docsPageFont('mono')).toBe('mono');
  });
});
