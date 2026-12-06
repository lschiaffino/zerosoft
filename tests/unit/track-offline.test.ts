import { describe, expect, it } from 'vitest';
import { getDb } from '@/lib/db';
import { createIssue, createProject, listStatuses, updateIssue } from '@/lib/track-data';
import { OFFLINE_LIMITS } from '@/lib/offline-prefs';
import { TRACK_OFFLINE_SCREENS, trackOfflineBudget, trackOfflineManifest } from '@/lib/track-offline';
import { offlineBatches, readTrackOffline, TRACK_OFFLINE_EVERY_MS, trackOfflineDue, writeTrackOffline } from '@/lib/track-offline-client';
import { makeUser } from './helpers';

/** Track entero en el dispositivo: qué se guarda, en qué orden y cuándo se vuelve a bajar. */

function memoryStorage() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
}

describe('Track sin conexión: lista de vistas', () => {
  it('pantallas, teams, proyectos e issues del workspace; primero los abiertos', async () => {
    const a = await makeUser('trk-off-a');
    const team = await createProject(a.id, null, { name: 'Offline Web' });
    const done = await createIssue(team.id, a.id, { title: 'Ya está', priority: 'low', description: [] });
    const open = await createIssue(team.id, a.id, { title: 'Abierto', priority: 'low', description: [] });
    const doneStatus = (await listStatuses(team.id)).find((s) => s.category === 'done')!;
    await updateIssue(done.id, { statusId: doneStatus.id });
    // El cerrado es el más reciente, igual va después del abierto.
    await getDb().prepare("UPDATE track_issues SET updated_at = datetime('now', '+1 minute') WHERE id = ?").run(done.id);

    const m = await trackOfflineManifest({ teamId: null, ownerId: a.id, budget: 100 });
    expect(m.paths.slice(0, TRACK_OFFLINE_SCREENS.length)).toEqual([...TRACK_OFFLINE_SCREENS]);
    expect(m.paths).toContain(`/app/track/team/${team.slug}`);
    expect(m.paths).toContain(`/app/track/team/${team.slug}/cycles`);
    const issues = m.paths.filter((p) => p.startsWith('/app/track/issue/'));
    expect(issues).toEqual([`/app/track/issue/${open.identifier}`, `/app/track/issue/${done.identifier}`]);
    expect(m).toMatchObject({ issues: 2, totalIssues: 2 });
  });

  it('nada de otro workspace', async () => {
    const a = await makeUser('trk-off-mine');
    const b = await makeUser('trk-off-other');
    const other = await createProject(b.id, null, { name: 'Ajeno' });
    const theirs = await createIssue(other.id, b.id, { title: 'De otro', priority: 'low', description: [] });
    const m = await trackOfflineManifest({ teamId: null, ownerId: a.id, budget: 100 });
    expect(m.paths.some((p) => p.includes(theirs.identifier) || p.includes(`/team/${other.slug}`))).toBe(false);
    expect(m.totalIssues).toBe(0);
  });

  it('respeta el tope de vistas del tamaño elegido', async () => {
    const a = await makeUser('trk-off-cap');
    const team = await createProject(a.id, null, { name: 'Muchos' });
    for (let i = 0; i < 6; i++) await createIssue(team.id, a.id, { title: `Issue ${i}`, priority: 'low', description: [] });
    const budget = TRACK_OFFLINE_SCREENS.length + 2 + 3;
    const m = await trackOfflineManifest({ teamId: null, ownerId: a.id, budget });
    expect(m.paths).toHaveLength(budget);
    expect(m).toMatchObject({ issues: 3, totalIssues: 6 });
    expect(trackOfflineBudget('max')).toBeLessThanOrEqual(OFFLINE_LIMITS.max.pages);
    expect(trackOfflineBudget('light')).toBeLessThan(trackOfflineBudget('normal'));
  });
});

describe('Track sin conexión: del lado del navegador', () => {
  it('lotes', () => {
    expect(offlineBatches([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(offlineBatches([], 20)).toEqual([]);
    expect(offlineBatches([1, 2], 0)).toEqual([[1], [2]]);
  });

  it('"mantener al día": cada 12 horas, por persona', () => {
    const s = memoryStorage();
    const now = 1_800_000_000_000;
    expect(readTrackOffline(s, 'p:w')).toEqual({ auto: false, at: null });
    expect(trackOfflineDue(readTrackOffline(s, 'p:w'), now)).toBe(false);
    writeTrackOffline(s, 'p:w', { auto: true });
    expect(trackOfflineDue(readTrackOffline(s, 'p:w'), now)).toBe(true);
    writeTrackOffline(s, 'p:w', { at: now });
    expect(trackOfflineDue(readTrackOffline(s, 'p:w'), now + 60_000)).toBe(false);
    expect(trackOfflineDue(readTrackOffline(s, 'p:w'), now + TRACK_OFFLINE_EVERY_MS)).toBe(true);
    // Otra persona en el mismo navegador no hereda el ajuste.
    expect(readTrackOffline(s, 'q:w').auto).toBe(false);
    writeTrackOffline(s, 'p:w', { at: null });
    expect(readTrackOffline(s, 'p:w').at).toBeNull();
  });
});
