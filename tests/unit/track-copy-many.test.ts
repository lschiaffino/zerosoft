import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const notices: string[] = [];
vi.mock('@/components/track/trackUndo', async (orig) => ({
  ...(await orig<typeof import('@/components/track/trackUndo')>()),
  pushNotice: (text: string) => notices.push(text),
}));

import { buildIssueActions, shortcutFor } from '@/components/track/trackCommands';
import type { TrackIssueWithStatus } from '@/lib/track-data';

const issue = (id: string, identifier: string, title: string) =>
  ({ id, identifier, title, project_id: 'p1', status_id: 's1', priority: 'none', labels: '[]', triage: 0 }) as unknown as TrackIssueWithStatus;

const data = { statuses: [], members: [], labels: [], cycles: [], milestones: [], priorities: [], meId: 'me', today: '2026-12-27' };
const t = (k: string, v?: Record<string, unknown>) => (v ? `${k}:${JSON.stringify(v)}` : k);
const build = (targets: TrackIssueWithStatus[]) => buildIssueActions(targets, data as never, { apply: () => undefined } as never, t as never, (iso) => iso);

describe('Copiar ID y link con varios issues seleccionados', () => {
  let clip: string[];
  beforeEach(() => {
    clip = [];
    notices.length = 0;
    vi.stubGlobal('navigator', { clipboard: { writeText: (s: string) => (clip.push(s), Promise.resolve()) } });
    vi.stubGlobal('window', { location: { origin: 'https://zerosoft.test' } });
  });
  afterEach(() => vi.unstubAllGlobals());

  const two = [issue('a', 'ENG-2', 'Login breaks'), issue('b', 'ENG-10', 'Export CSV')];

  it('⌘. copia los IDs en el orden de la lista, separados por coma', () => {
    const sc = shortcutFor({ key: '.', code: 'Period', metaKey: true, ctrlKey: false, shiftKey: false, altKey: false });
    expect(sc).toEqual({ run: 'copy-id' });
    const action = build(two).find((a) => a.id === 'copy-id');
    expect(action?.label).toBe('copyIds:{"count":2}');
    expect(action?.meta).toBe('⌘.');
    action!.run!();
    expect(clip).toEqual(['ENG-2, ENG-10']);
    expect(notices).toEqual(['copied:{"what":"idsCount:{\\"count\\":2}"}']);
  });

  it('⌘⇧, copia un link por línea', () => {
    const action = build(two).find((a) => a.id === 'copy-link');
    expect(action?.label).toBe('copyLinks:{"count":2}');
    action!.run!();
    const lines = clip[0].split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^https:\/\/zerosoft\.test\/app\/track\/issue\/ENG-2\b/);
    expect(lines[1]).toMatch(/^https:\/\/zerosoft\.test\/app\/track\/issue\/ENG-10\b/);
  });

  it('la rama sigue siendo de un solo issue', () => {
    expect(build(two).some((a) => a.id === 'copy-branch')).toBe(false);
  });

  it('con un solo issue no cambia: copia su ID', () => {
    const action = build([two[1]]).find((a) => a.id === 'copy-id');
    expect(action?.label).toBe('copyId');
    action!.run!();
    expect(clip).toEqual(['ENG-10']);
    expect(build([two[1]]).some((a) => a.id === 'copy-branch')).toBe(true);
  });
});
