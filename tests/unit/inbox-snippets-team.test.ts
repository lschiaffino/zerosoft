import { describe, expect, it } from 'vitest';
import { createSnippet, deleteSnippet, listSnippets, sharedSnippetsVersion, updateSnippet } from '@/lib/inbox/core';
import { snippetCreateSchema } from '@/lib/inbox/schemas';
import { makeUser } from './helpers';

/** Inbox: snippets compartidos con el equipo (los ve y usa el workspace donde se compartieron; solo quien los creó los cambia). */
describe('Inbox: snippets del equipo', () => {
  const ws = () => `ws-snip-${Math.random().toString(36).slice(2, 10)}`;

  it('el pedido acepta compartir', () => {
    expect(snippetCreateSchema.safeParse({ title: 'A', body: 'B', shared: true }).success).toBe(true);
    expect(snippetCreateSchema.safeParse({ title: 'A', body: 'B', shared: 'yes' }).success).toBe(false);
  });

  it('un snippet compartido lo ve el resto del workspace, con su autora, y no se edita ni se borra desde otra cuenta', async () => {
    const team = ws();
    const ana = await makeUser('Ana Team');
    const beto = await makeUser('Beto Team');
    const shared = await createSnippet(ana.id, { title: 'Prices', body: 'Hi {first_name}', shortcut: 'prices', shared: true }, team);
    await createSnippet(ana.id, { title: 'Private', body: 'Only mine' }, team);
    await createSnippet(beto.id, { title: 'Mine', body: 'Beto text' }, team);

    expect(shared).toMatchObject({ shared: true, mine: true });
    const mineForAna = await listSnippets(ana.id, team);
    expect(mineForAna.map((s) => [s.title, s.mine, s.shared])).toEqual([
      ['Prices', true, true],
      ['Private', true, false],
    ]);

    // Beto: los suyos primero, después el compartido de Ana con su nombre; el privado de Ana no.
    const forBeto = await listSnippets(beto.id, team);
    expect(forBeto.map((s) => [s.title, s.mine])).toEqual([
      ['Mine', true],
      ['Prices', false],
    ]);
    expect(forBeto[1].author).toBe('Ana Team');

    // Sin el workspace (o con otro), no aparece.
    expect((await listSnippets(beto.id)).map((s) => s.title)).toEqual(['Mine']);
    expect((await listSnippets(beto.id, ws())).map((s) => s.title)).toEqual(['Mine']);

    // Beto no lo cambia ni lo borra.
    await expect(updateSnippet(beto.id, shared.id, { body: 'changed' }, team)).rejects.toMatchObject({ code: 'not_found' });
    await expect(deleteSnippet(beto.id, shared.id)).rejects.toMatchObject({ code: 'not_found' });
    expect((await listSnippets(beto.id, team)).find((s) => s.id === shared.id)?.body).toBe('Hi {first_name}');
  });

  it('dejar de compartir lo saca del equipo y cambia la versión que ve el resto', async () => {
    const team = ws();
    const ana = await makeUser('Ana Version');
    const beto = await makeUser('Beto Version');
    const before = await sharedSnippetsVersion(beto.id, team);
    const s = await createSnippet(ana.id, { title: 'Hours', body: 'We open at 9', shared: true }, team);
    const shared = await sharedSnippetsVersion(beto.id, team);
    expect(shared).not.toBe(before);
    // Lo propio no entra en la versión del equipo (ya cambia la revisión de quien lo edita).
    expect(await sharedSnippetsVersion(ana.id, team)).toBe(before);

    await updateSnippet(ana.id, s.id, { shared: false }, team);
    expect((await listSnippets(beto.id, team)).map((x) => x.title)).toEqual([]);
    expect(await sharedSnippetsVersion(beto.id, team)).toBe(before);
    expect((await listSnippets(ana.id, team))[0]).toMatchObject({ title: 'Hours', shared: false, mine: true });

    // Compartirlo sin workspace no lo comparte.
    const solo = await createSnippet(ana.id, { title: 'Solo', body: 'x', shared: true });
    expect(solo.shared).toBe(false);
  });
});
