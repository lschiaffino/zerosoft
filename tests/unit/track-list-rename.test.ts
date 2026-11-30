import { describe, expect, it, vi } from 'vitest';
import { buildIssueActions, shortcutFor, type CommandData } from '@/components/track/trackCommands';
import type { TrackIssueWithStatus } from '@/lib/track-data';

const key = (k: string) => shortcutFor({ key: k, code: '', metaKey: false, ctrlKey: false, shiftKey: false, altKey: false });

const data: CommandData = { statuses: [], members: [], labels: [], cycles: [], milestones: [], priorities: [], meId: 'u1', today: '2030-01-01' };
const issue = { id: 'i1', identifier: 'WEB-1', title: 'Uno', project_id: 'p1', labels: '[]', priority: 'none' } as unknown as TrackIssueWithStatus;
const t = (k: string) => k;

describe('Track: renombrar desde la lista', () => {
  it('R es renombrar (como Linear); ⇧R y ⌘R no', () => {
    expect(key('r')).toEqual({ run: 'rename' });
    expect(shortcutFor({ key: 'R', code: 'KeyR', metaKey: false, ctrlKey: false, shiftKey: true, altKey: false })).toBeNull();
    expect(shortcutFor({ key: 'r', code: 'KeyR', metaKey: true, ctrlKey: false, shiftKey: false, altKey: false })).toBeNull();
  });

  it('⌘K ofrece Rename con un solo issue y lo pide a la vista', () => {
    const rename = vi.fn();
    const one = buildIssueActions([issue], data, { apply: () => undefined, rename }, t, (d) => d);
    const action = one.find((a) => a.id === 'rename');
    expect(action?.meta).toBe('R');
    action?.run?.();
    expect(rename).toHaveBeenCalledWith(issue);
    const many = buildIssueActions([issue, { ...issue, id: 'i2' }], data, { apply: () => undefined, rename }, t, (d) => d);
    expect(many.some((a) => a.id === 'rename')).toBe(false);
  });
});
