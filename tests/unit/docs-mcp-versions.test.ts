import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { addMember, createTeam } from '@/lib/teams';
import { createPage, getPage, listVersions, restoreVersion, updatePage } from '@/lib/docs-platform';
import { docsActorFor } from '@/lib/docs-platform-access';
import { saveDocVersion } from '@/lib/docs-versions';
import { handleDocsRpc } from '@/lib/docs-mcp';
import { makeUser } from './helpers';

beforeEach(() => {
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  vi.stubEnv('DOCS_EVENT_WINDOW_SEC', '0');
});

async function workspace(label: string) {
  const user = await makeUser(label);
  return { user, actor: (await docsActorFor(user.id, user.id))! };
}

/** Página con una versión guardada ("v1") y un cambio posterior ("v2"). */
async function pageWithVersion(label: string) {
  const ws = await workspace(label);
  const page = await createPage(ws.actor, { title: 'Plan', markdown: 'Budget is 10' });
  const versionId = (await saveDocVersion(ws.user.id, page.id, ws.user.id, 'manual'))!;
  await updatePage(ws.actor, page.id, { textEdits: [{ find: '10', with: '99' }], title: 'Plan (bad edit)' });
  return { ...ws, page, versionId };
}

const rpc = (actor: Awaited<ReturnType<typeof workspace>>['actor'], scopes: Array<'docs:read' | 'docs:write'>, name: string, args: Record<string, unknown>) =>
  handleDocsRpc({ actor, scopes }, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });

describe('Docs MCP: versiones', () => {
  it('lista las versiones sin emails y restaura la elegida, guardando antes el estado actual', async () => {
    const { actor, user, page, versionId } = await pageWithVersion('dmv-ok');
    const list = await listVersions(actor, page.id);
    expect(list[0]).toMatchObject({ id: versionId, kind: 'manual', title: 'Plan' });
    expect(JSON.stringify(list)).not.toContain(user.email);

    const restored = await restoreVersion(actor, page.id, versionId);
    expect(restored.title).toBe('Plan');
    expect(restored.markdown).toContain('Budget is 10');
    // El estado de antes de restaurar quedó como versión: se puede deshacer.
    const after = await listVersions(actor, page.id);
    expect(after[0]).toMatchObject({ kind: 'restore', title: 'Plan (bad edit)' });
    const audit = (await getDb().prepare("SELECT action, detail FROM docs_audit WHERE page_id = ? AND action = 'version.restored'").all(page.id)) as Array<{ detail: string }>;
    expect(audit.map((a) => a.detail)).toEqual([versionId]);
  });

  it('por MCP: list_versions con docs:read; restore_version pide docs:write', async () => {
    const { actor, page, versionId } = await pageWithVersion('dmv-mcp');
    const list = await rpc(actor, ['docs:read'], 'list_versions', { pageId: page.id });
    expect((list?.result as { structuredContent: { versions: Array<{ id: string }> } }).structuredContent.versions[0].id).toBe(versionId);
    const denied = await rpc(actor, ['docs:read'], 'restore_version', { pageId: page.id, versionId });
    expect((denied?.result as { isError: boolean }).isError).toBe(true);
    expect((await getPage(actor, page.id)).title).toBe('Plan (bad edit)');
    const ok = await rpc(actor, ['docs:write'], 'restore_version', { pageId: page.id, versionId });
    expect((ok?.result as { isError: boolean }).isError).toBe(false);
    expect((await getPage(actor, page.id)).title).toBe('Plan');
  });

  it('sin acceso no ve ni restaura nada: otro workspace, solo lectura, bloqueada, versión de otra página', async () => {
    const { user: owner, actor, page, versionId } = await pageWithVersion('dmv-perm');
    const stranger = await workspace('dmv-stranger');
    await expect(listVersions(stranger.actor, page.id)).rejects.toMatchObject({ status: 404 });
    await expect(restoreVersion(stranger.actor, page.id, versionId)).rejects.toMatchObject({ status: 404 });

    await getDb().prepare('UPDATE docs_pages SET member_role = ? WHERE id = ?').run('view', page.id);
    const member = await makeUser('dmv-viewer');
    const team = await createTeam(owner.id, 'T');
    await addMember(team.id, member.id, 'member');
    const viewer = (await docsActorFor(owner.id, member.id))!;
    expect(await listVersions(viewer, page.id)).toHaveLength(1);
    await expect(restoreVersion(viewer, page.id, versionId)).rejects.toMatchObject({ status: 403 });

    await getDb().prepare('UPDATE docs_pages SET locked = 1 WHERE id = ?').run(page.id);
    await expect(restoreVersion(actor, page.id, versionId)).rejects.toMatchObject({ status: 423 });
    await getDb().prepare('UPDATE docs_pages SET locked = 0 WHERE id = ?').run(page.id);

    // Una versión de otra página (aunque sea del mismo workspace) no sirve.
    const other = await createPage(actor, { title: 'Other', markdown: 'x' });
    await expect(restoreVersion(actor, other.id, versionId)).rejects.toMatchObject({ code: 'version_not_found', status: 404 });
    await expect(restoreVersion(actor, page.id, '')).rejects.toMatchObject({ status: 404 });
    expect((await getPage(actor, page.id)).title).toBe('Plan (bad edit)');
  });
});
