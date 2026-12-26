/**
 * Sign en pausa (lib/workspace-apps.ts, PLATFORM_GATED_APPS): un workspace nuevo no lo abre, el staff sí, el staff lo
 * habilita y lo cierra, y la migración se lo deja a quien ya lo usaba. Datos inventados.
 */
import { describe, expect, it } from 'vitest';
import { getClient, getDb } from '@/lib/db';
import { blockedAppsFor, loadWorkspaceAppAccess, platformGatedFor, setPlatformApp } from '@/lib/workspace-apps';
import migration from '@/lib/schema/migration-files/20261217_0426_platform_app_grants';
import { makeUser } from './helpers';

const subject = (id: string, staff = false) => ({ ownerId: id, personId: id, role: 'owner', email: null, staff });

describe('Sign en pausa', () => {
  it('un workspace nuevo no abre Sign; el staff sí', async () => {
    const u = await makeUser('gate');
    expect(await blockedAppsFor(subject(u.id))).toContain('sign');
    expect(await blockedAppsFor(subject(u.id, true))).not.toContain('sign');
    expect(platformGatedFor(new Set(), true)).toEqual([]);
    expect(platformGatedFor(new Set(['sign']), false)).toEqual([]);
  });

  it('el staff lo habilita y lo vuelve a cerrar; solo para apps en pausa', async () => {
    const staff = await makeUser('staff');
    const u = await makeUser('gate');
    expect(await setPlatformApp(u.id, 'sign', true, staff.id)).toBe(true);
    expect(await setPlatformApp(u.id, 'sign', true, staff.id)).toBe(false);
    expect(await blockedAppsFor(subject(u.id))).not.toContain('sign');
    expect((await loadWorkspaceAppAccess(u.id)).grants.has('sign')).toBe(true);
    expect(await setPlatformApp(u.id, 'sign', false, staff.id)).toBe(true);
    expect(await blockedAppsFor(subject(u.id))).toContain('sign');
    expect(await setPlatformApp(u.id, 'crm', true, staff.id)).toBe(false);
  });

  it('las reglas del workspace siguen valiendo junto con la habilitación', async () => {
    const u = await makeUser('gate');
    await setPlatformApp(u.id, 'sign', true, u.id);
    await getDb()
      .prepare("INSERT INTO workspace_apps (owner_id, app, mode, people, teams, denied, updated_by, updated_at) VALUES (?, 'crm', 'off', '[]', '[]', '[]', ?, datetime('now'))")
      .run(u.id, u.id);
    const { rules, grants } = await loadWorkspaceAppAccess(u.id);
    expect(rules.crm?.mode).toBe('off');
    expect(grants.has('sign')).toBe(true);
    const blocked = await blockedAppsFor(subject(u.id));
    expect(blocked).toContain('crm');
    expect(blocked).not.toContain('sign');
  });

  it('la migración se lo deja a los workspaces que ya usaban Sign (y tolera correr dos veces)', async () => {
    const used = await makeUser('used');
    const unused = await makeUser('unused');
    const now = new Date().toISOString();
    await getDb()
      .prepare(
        "INSERT INTO sign_templates (id, workspace_id, created_by, name, created_at, updated_at) VALUES (?, ?, ?, 'T', ?, ?)",
      )
      .run(`tpl_${used.id}`, used.id, used.id, now, now);
    await migration.up(getClient());
    await migration.up(getClient());
    expect(await blockedAppsFor(subject(used.id))).not.toContain('sign');
    expect(await blockedAppsFor(subject(unused.id))).toContain('sign');
  });
});
