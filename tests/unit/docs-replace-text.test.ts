import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { addMember, createTeam } from '@/lib/teams';
import { getDocPageRow, parseBlocks, updateDocPage } from '@/lib/docs';
import { defaultDatabase } from '@/lib/docs-database';
import type { DocsBlock } from '@/lib/docs-types';
import { createPage, getPage, updatePage } from '@/lib/docs-platform';
import { docsActorFor } from '@/lib/docs-platform-access';
import { handleDocsRpc } from '@/lib/docs-mcp';
import { applyTextEdits, replaceInHtml } from '@/lib/docs-replace-text';
import { makeUser } from './helpers';

beforeEach(() => {
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  vi.stubEnv('DOCS_EVENT_WINDOW_SEC', '0');
});

const p = (content: string, extra: Partial<DocsBlock> = {}): DocsBlock => ({ id: crypto.randomUUID(), type: 'paragraph', content, ...extra });

describe('replaceInHtml (HTML-lite sin DOM)', () => {
  it('reemplaza dentro y a través de marcas, conservando el formato del resto', () => {
    expect(replaceInHtml('Ship in <strong>Q3</strong> please', 'Q3', 'Q4').html).toBe('Ship in <strong>Q4</strong> please');
    // Cruza una negrita: el texto nuevo queda donde empezaba la coincidencia.
    expect(replaceInHtml('Ship <strong>in Q3</strong> now', 'Ship in', 'Launch').html).toBe('Launch<strong> Q3</strong> now');
    // Una negrita entera que desaparece no deja tags vacíos.
    expect(replaceInHtml('a <em>old</em> b', 'old', '').html).toBe('a  b');
  });

  it('es exacto: mayúsculas y tildes cuentan; entidades y espacios duros se leen como texto', () => {
    expect(replaceInHtml('Acme and acme', 'acme', 'X')).toEqual({ html: 'Acme and X', count: 1 });
    expect(replaceInHtml('café y cafe', 'cafe', 'té').count).toBe(1);
    expect(replaceInHtml('R&amp;D &lt;team&gt;', 'R&D <team>', 'R&D <squad>').html).toBe('R&amp;D &lt;squad&gt;');
    expect(replaceInHtml('one\u00a0two', 'one two', 'ok').html).toBe('ok');
  });

  it('no parte links a páginas, fechas, ecuaciones, sugerencias ni saltos de línea', () => {
    const link = 'See <a href="/app/docs/p1" data-page="p1">Roadmap</a> now';
    expect(replaceInHtml(link, 'Roadmap', 'X')).toEqual({ html: link, count: 0 });
    expect(replaceInHtml('<span data-date="2026-01-02">Jan 2</span>', 'Jan', 'X').count).toBe(0);
    expect(replaceInHtml('<span data-tex="x^2">x^2</span>', 'x', 'y').count).toBe(0);
    expect(replaceInHtml('a<br>b', 'a\nb', 'c').count).toBe(0);
    // Un comentario sí se conserva alrededor del texto nuevo.
    expect(replaceInHtml('<span data-comment="c1">draft text</span>', 'draft', 'final').html).toBe('<span data-comment="c1">final text</span>');
  });

  it('un link externo conserva su href', () => {
    expect(replaceInHtml('<a href="https://x.com">old site</a>', 'old', 'new').html).toBe('<a href="https://x.com">new site</a>');
  });
});

describe('applyTextEdits', () => {
  it('una coincidencia sin all; varias o ninguna devuelven error y no cambian nada', () => {
    const blocks = [p('Q3 goals'), p('Q3 budget'), p('Other')];
    expect(applyTextEdits(blocks, [{ find: 'Q3', with: 'Q4' }])).toEqual({ ok: false, error: 'multiple_matches', index: 0, matches: 2 });
    expect(applyTextEdits(blocks, [{ find: 'Other', with: 'X' }, { find: 'nope', with: 'y' }])).toMatchObject({ ok: false, error: 'no_match', index: 1 });
    const all = applyTextEdits(blocks, [{ find: 'Q3', with: 'Q4', all: true }]);
    expect(all.ok && all.count).toBe(2);
    if (!all.ok) return;
    expect(all.blocks.map((b) => b.content)).toEqual(['Q4 goals', 'Q4 budget', 'Other']);
    // Los ids no cambian; el bloque sin coincidencias es el mismo objeto.
    expect(all.blocks.map((b) => b.id)).toEqual(blocks.map((b) => b.id));
    expect(all.blocks[2]).toBe(blocks[2]);
  });

  it('cambios en orden sobre el resultado anterior; leyendas y celdas; no toca bases', () => {
    const table: DocsBlock = { id: 't', type: 'table', content: '', rows: [['Owner', 'Ana']], cells: 'html' };
    const img: DocsBlock = { id: 'i', type: 'image', content: '', url: 'https://x/y.png', caption: 'Ana at work' };
    const db: DocsBlock = { id: 'd', type: 'database', content: 'Ana', db: defaultDatabase() };
    const r = applyTextEdits([p('Hi Ana'), table, img, db], [
      { find: 'Ana', with: 'Bea', all: true },
      { find: 'Hi Bea', with: 'Hello Bea' },
    ]);
    expect(r.ok && r.count).toBe(4);
    if (!r.ok) return;
    expect(r.blocks[0].content).toBe('Hello Bea');
    expect(r.blocks[1].rows).toEqual([['Owner', 'Bea']]);
    expect(r.blocks[2].caption).toBe('Bea at work');
    expect(r.blocks[3]).toBe(db);
  });

  it('salta lo de adentro de un sincronizado sin permiso de edición', () => {
    const synced: DocsBlock = { id: 's', type: 'synced', content: '', synced_id: 'x', no_edit: true };
    const inside = p('Ana inside', { indent: 1 });
    const r = applyTextEdits([synced, inside, p('Ana outside')], [{ find: 'Ana', with: 'Bea' }]);
    expect(r.ok && r.blocks[1].content).toBe('Ana inside');
    expect(r.ok && r.blocks[2].content).toBe('Bea outside');
  });
});

async function workspace(label: string) {
  const user = await makeUser(label);
  return { user, actor: (await docsActorFor(user.id, user.id))! };
}

async function pageWithDatabaseInMiddle(actor: Awaited<ReturnType<typeof workspace>>['actor']) {
  const page = await createPage(actor, { title: 'Plan', markdown: 'Intro for **Q3**\n\nOutro' });
  const row = (await getDocPageRow(page.id))!;
  const [intro, outro] = parseBlocks(row.content);
  const db: DocsBlock = { id: crypto.randomUUID(), type: 'database', content: '', db: defaultDatabase() };
  // Un comentario sobre "Outro" (la marca data-comment en el texto).
  const commented = { ...outro, content: '<span data-comment="c1">Outro</span>' };
  await updateDocPage(row.user_id, page.id, { content: [intro, db, commented] });
  return { page, ids: [intro.id, db.id, outro.id] };
}

describe('updatePage con textEdits (API y MCP)', () => {
  it('antes: reescribir en Markdown cambia todos los ids y manda la base al final', async () => {
    const { actor } = await workspace('drt-before');
    const { page, ids } = await pageWithDatabaseInMiddle(actor);
    await updatePage(actor, page.id, { markdown: 'Intro for **Q4**\n\nOutro' });
    const after = parseBlocks((await getDocPageRow(page.id))!.content);
    expect(after.map((b) => b.id)).not.toContain(ids[0]);
    expect(after[after.length - 1].type).toBe('database');
    expect(JSON.stringify(after)).not.toContain('data-comment');
  });

  it('reemplaza conservando ids, formato y el lugar de la base; devuelve cuántas cambió', async () => {
    const { actor } = await workspace('drt-keep');
    const { page, ids } = await pageWithDatabaseInMiddle(actor);
    const out = await updatePage(actor, page.id, { textEdits: [{ find: 'Q3', with: 'Q4' }] });
    expect(out.replaced).toBe(1);
    expect(out.markdown).toContain('**Q4**');
    const after = parseBlocks((await getDocPageRow(page.id))!.content);
    expect(after.map((b) => b.id)).toEqual(ids);
    expect(after[1].type).toBe('database');
    expect(after[2].content).toBe('<span data-comment="c1">Outro</span>');
  });

  it('errores: no encontrado, ambiguo y mezclado con markdown; la página no cambia', async () => {
    const { actor } = await workspace('drt-errors');
    const page = await createPage(actor, { title: 'E', markdown: 'one one' });
    const before = (await getDocPageRow(page.id))!.updated_at;
    await expect(updatePage(actor, page.id, { textEdits: [{ find: 'two', with: 'x' }] })).rejects.toMatchObject({ code: 'no_match:replace[0]', status: 400 });
    await expect(updatePage(actor, page.id, { textEdits: [{ find: 'one', with: 'x' }] })).rejects.toMatchObject({ code: 'multiple_matches:replace[0] matches 2 times' });
    await expect(updatePage(actor, page.id, { markdown: 'x', textEdits: [{ find: 'one', with: 'x' }] })).rejects.toMatchObject({ status: 400 });
    expect((await getDocPageRow(page.id))!.updated_at).toBe(before);
    expect((await updatePage(actor, page.id, { textEdits: [{ find: 'one', with: 'x', all: true }] })).markdown.trim()).toBe('x x');
  });

  it('sin acceso no cambia nada: otro workspace 404, solo lectura 403, bloqueada 423', async () => {
    const { user: owner, actor } = await workspace('drt-perm');
    const page = await createPage(actor, { title: 'Private', markdown: 'secret plan' });
    const stranger = await workspace('drt-stranger');
    await expect(updatePage(stranger.actor, page.id, { textEdits: [{ find: 'secret', with: 'x' }] })).rejects.toMatchObject({ status: 404 });
    await getDb().prepare('UPDATE docs_pages SET member_role = ? WHERE id = ?').run('view', page.id);
    const member = await makeUser('drt-viewer');
    const team = await createTeam(owner.id, 'T');
    await addMember(team.id, member.id, 'member');
    const viewer = (await docsActorFor(owner.id, member.id))!;
    await expect(updatePage(viewer, page.id, { textEdits: [{ find: 'secret', with: 'x' }] })).rejects.toMatchObject({ status: 403 });
    await getDb().prepare('UPDATE docs_pages SET locked = 1 WHERE id = ?').run(page.id);
    await expect(updatePage(actor, page.id, { textEdits: [{ find: 'secret', with: 'x' }] })).rejects.toMatchObject({ status: 423 });
    expect((await getPage(actor, page.id)).markdown).toContain('secret plan');
  });

  it('MCP replace_text: con docs:write cambia; con docs:read o sin datos válidos, error', async () => {
    const { actor } = await workspace('drt-mcp');
    const page = await createPage(actor, { title: 'M', markdown: 'Price is 10' });
    const call = (scopes: Array<'docs:read' | 'docs:write'>, args: Record<string, unknown>) =>
      handleDocsRpc({ actor, scopes }, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'replace_text', arguments: args } });
    const list = await handleDocsRpc({ actor, scopes: ['docs:write'] }, { jsonrpc: '2.0', id: 0, method: 'tools/list' });
    expect(JSON.stringify(list?.result)).toContain('replace_text');
    const denied = await call(['docs:read'], { pageId: page.id, edits: [{ find: '10', with: '12' }] });
    expect((denied?.result as { isError: boolean }).isError).toBe(true);
    const bad = await call(['docs:write'], { pageId: page.id, edits: [{ find: '', with: 'x' }] });
    expect((bad?.result as { isError: boolean }).isError).toBe(true);
    const ok = await call(['docs:write'], { pageId: page.id, edits: [{ find: '10', with: '12' }] });
    expect((ok?.result as { structuredContent: { replaced: number } }).structuredContent.replaced).toBe(1);
    expect((await getPage(actor, page.id)).markdown).toContain('Price is 12');
  });
});
