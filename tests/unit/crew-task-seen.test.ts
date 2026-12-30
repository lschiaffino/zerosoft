import { describe, expect, it } from 'vitest';
import { isNewTask, markSeen, markUnread, MAX_SEEN, parseSeen, unreadKey, type SeenState } from '@/lib/crew/task-seen';

const since = '2026-12-30T00:00:00.000Z';
const base: SeenState = { since, seen: {} };
const task = (over: Partial<{ id: string; status: 'queued' | 'starting' | 'running' | 'done' | 'failed' | 'canceled'; mine: boolean; finishedAt: string | null }> = {}) => ({
  id: 't1',
  status: 'done' as const,
  mine: true,
  finishedAt: '2026-12-30T01:00:00.000Z',
  ...over,
});

describe('crew task seen: parseSeen', () => {
  it('rejects missing, broken or foreign data', () => {
    expect(parseSeen(null)).toBeNull();
    expect(parseSeen('')).toBeNull();
    expect(parseSeen('{')).toBeNull();
    expect(parseSeen('[]')).toBeNull();
    expect(parseSeen(JSON.stringify({ since: 'yesterday' }))).toBeNull();
    expect(parseSeen(JSON.stringify({ since: 5 }))).toBeNull();
  });

  it('keeps valid entries and drops bad ones', () => {
    const raw = JSON.stringify({ since, seen: { ok: '2026-12-30T02:00:00.000Z', bad: 'nope', num: 3, ['x'.repeat(81)]: since } });
    expect(parseSeen(raw)).toEqual({ since, seen: { ok: '2026-12-30T02:00:00.000Z' } });
    expect(parseSeen(JSON.stringify({ since, seen: ['a'] }))).toEqual({ since, seen: {} });
  });

  it('caps what it keeps, newest first', () => {
    const seen: Record<string, string> = {};
    for (let i = 0; i < MAX_SEEN + 20; i++) seen[`t${i}`] = new Date(Date.parse(since) + i * 1000).toISOString();
    const out = parseSeen(JSON.stringify({ since, seen }))!;
    expect(Object.keys(out.seen)).toHaveLength(MAX_SEEN);
    expect(out.seen[`t${MAX_SEEN + 19}`]).toBeDefined();
    expect(out.seen.t0).toBeUndefined();
  });
});

describe('crew task seen: isNewTask', () => {
  it('a task of mine that finished after the baseline and that I never opened is new', () => {
    expect(isNewTask(task(), base)).toBe(true);
    expect(isNewTask(task({ status: 'failed' }), base)).toBe(true);
    expect(isNewTask(task({ status: 'canceled' }), base)).toBe(true);
  });

  it('nothing is new before the baseline exists', () => {
    expect(isNewTask(task(), null)).toBe(false);
  });

  it('tasks that finished before the first visit stay quiet', () => {
    expect(isNewTask(task({ finishedAt: '2026-12-29T23:59:59.000Z' }), base)).toBe(false);
    expect(isNewTask(task({ finishedAt: since }), base)).toBe(false);
  });

  it('running or never-finished tasks are not new', () => {
    for (const status of ['queued', 'starting', 'running'] as const) expect(isNewTask(task({ status }), base)).toBe(false);
    expect(isNewTask(task({ finishedAt: null }), base)).toBe(false);
    expect(isNewTask(task({ finishedAt: 'garbage' }), base)).toBe(false);
  });

  it("someone else's shared task is never new for me", () => {
    expect(isNewTask(task({ mine: false }), base)).toBe(false);
  });

  it('opening it clears it, and a follow-up that finishes later brings it back', () => {
    const opened = markSeen(base, [task()]);
    expect(isNewTask(task(), opened)).toBe(false);
    expect(isNewTask(task({ finishedAt: '2026-12-30T03:00:00.000Z' }), opened)).toBe(true);
  });
});

describe('crew task seen: markSeen', () => {
  it('returns the same state when nothing changes', () => {
    const opened = markSeen(base, [task()]);
    expect(markSeen(opened, [task()])).toBe(opened);
    expect(markSeen(base, [task({ status: 'running' })])).toBe(base);
    expect(markSeen(base, [task({ finishedAt: null })])).toBe(base);
  });

  it('marks several at once without touching the baseline or the input', () => {
    const out = markSeen(base, [task({ id: 'a' }), task({ id: 'b', status: 'failed' })]);
    expect(out.since).toBe(since);
    expect(Object.keys(out.seen).sort()).toEqual(['a', 'b']);
    expect(base.seen).toEqual({});
  });
});

describe('crew task seen: markUnread', () => {
  const old = task({ id: 'old', finishedAt: '2026-12-29T10:00:00.000Z' });

  it('a task I opened, or one that finished before the baseline, is new again until I open it', () => {
    const opened = markSeen(base, [task(), old]);
    const back = markUnread(opened, [task(), old]);
    expect(isNewTask(task(), back)).toBe(true);
    expect(isNewTask(old, back)).toBe(true);
    const reopened = markSeen(back, [old]);
    expect(isNewTask(old, reopened)).toBe(false);
    expect(isNewTask(task(), reopened)).toBe(true);
    expect(reopened.unread).toEqual(['t1']);
    expect(markSeen(reopened, [task()]).unread).toBeUndefined();
  });

  it('skips running tasks and tasks that are not mine, and returns the same state when nothing changes', () => {
    expect(markUnread(base, [task({ status: 'running' }), task({ mine: false }), task({ finishedAt: null })])).toBe(base);
    const back = markUnread(base, [task()]);
    expect(markUnread(back, [task()])).toBe(back);
    expect(isNewTask(task({ mine: false }), markUnread(base, [task({ mine: false })]))).toBe(false);
  });

  it('round-trips through storage, and old or broken unread lists parse', () => {
    const back = markUnread(markSeen(base, [task()]), [task()]);
    expect(parseSeen(JSON.stringify(back))).toEqual(back);
    expect(parseSeen(JSON.stringify({ since, seen: {}, unread: 'x' }))).toEqual({ since, seen: {} });
    expect(parseSeen(JSON.stringify({ since, seen: {}, unread: ['a', 'a', 3, '', 'x'.repeat(81), 'b'] }))).toEqual({ since, seen: {}, unread: ['a', 'b'] });
  });

  it('caps the unread list, keeping the latest marks', () => {
    const many = Array.from({ length: MAX_SEEN + 5 }, (_, i) => task({ id: `u${i}` }));
    const out = markUnread(base, many);
    expect(out.unread).toHaveLength(MAX_SEEN);
    expect(out.unread?.includes(`u${MAX_SEEN + 4}`)).toBe(true);
    expect(out.unread?.includes('u0')).toBe(false);
  });
});

describe('crew task seen: unreadKey', () => {
  const ev = (over: Partial<Parameters<typeof unreadKey>[0]> = {}) => ({ key: 'U', shiftKey: true, metaKey: false, ctrlKey: false, altKey: false, defaultPrevented: false, isComposing: false, target: null, ...over });
  it('Shift+U only, never while typing or with another modifier', () => {
    expect(unreadKey(ev())).toBe(true);
    expect(unreadKey(ev({ key: 'u', shiftKey: false }))).toBe(false);
    expect(unreadKey(ev({ metaKey: true }))).toBe(false);
    expect(unreadKey(ev({ ctrlKey: true }))).toBe(false);
    expect(unreadKey(ev({ defaultPrevented: true }))).toBe(false);
    expect(unreadKey(ev({ target: { tagName: 'TEXTAREA', isContentEditable: false } as unknown as EventTarget }))).toBe(false);
    expect(unreadKey(ev({ target: { tagName: 'DIV', isContentEditable: true } as unknown as EventTarget }))).toBe(false);
  });
});
