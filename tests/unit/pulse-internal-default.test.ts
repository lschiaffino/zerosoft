import { afterAll, describe, expect, it } from 'vitest';
import { nanoid } from 'nanoid';
import { getDb, upsertUser } from '@/lib/db';
import { createProject, getProject, toProjectDto, updateProject } from '@/lib/analytics/projects';
import { withInternalDefault } from '@/lib/analytics/insight-defaults';

const created: string[] = [];
afterAll(async () => {
  for (const id of created) await getDb().prepare('DELETE FROM analytics_projects WHERE id = ?').run(id);
});

describe('Pulse: excluir gente interna por defecto en los insights nuevos', () => {
  it('el ajuste del proyecto arranca apagado, se guarda y se lee en el DTO', async () => {
    const user = await upsertUser({ email: `an-intdef-${nanoid(8)}@test.dev` });
    const p = await createProject(user.id, user.id, 'P');
    created.push(p.id);
    expect(toProjectDto(p).internalDefault).toBe(false);
    await updateProject(user.id, p.id, { internalDefault: true });
    expect(toProjectDto((await getProject(user.id, p.id))!).internalDefault).toBe(true);
    // Cambiar otro ajuste no lo toca.
    await updateProject(user.id, p.id, { testFilters: [] });
    expect(toProjectDto((await getProject(user.id, p.id))!).internalDefault).toBe(true);
    await updateProject(user.id, p.id, { internalDefault: false });
    expect(toProjectDto((await getProject(user.id, p.id))!).internalDefault).toBe(false);
  });

  it('otro workspace no puede cambiarlo', async () => {
    const owner = await upsertUser({ email: `an-intdef-${nanoid(8)}@test.dev` });
    const other = await upsertUser({ email: `an-intdef-${nanoid(8)}@test.dev` });
    const p = await createProject(owner.id, owner.id, 'P');
    created.push(p.id);
    expect(await updateProject(other.id, p.id, { internalDefault: true })).toBeNull();
    expect(toProjectDto((await getProject(owner.id, p.id))!).internalDefault).toBe(false);
  });

  it('prende excludeInternal solo en las consultas que lo tienen', () => {
    const drafts = {
      trends: { kind: 'trends', excludeInternal: false },
      funnel: { kind: 'funnel', excludeInternal: false },
      paths: { kind: 'paths' },
      sql: { kind: 'sql', sql: 'SELECT 1' },
    };
    const on = withInternalDefault(drafts, true);
    expect(on.trends.excludeInternal).toBe(true);
    expect(on.funnel.excludeInternal).toBe(true);
    expect(on.paths).toEqual({ kind: 'paths' });
    expect(on.sql).toEqual({ kind: 'sql', sql: 'SELECT 1' });
    // No cambia el original.
    expect(drafts.trends.excludeInternal).toBe(false);
    expect(withInternalDefault(drafts, false)).toBe(drafts);
  });
});
