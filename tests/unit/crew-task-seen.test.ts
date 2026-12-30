import { describe, expect, it } from 'vitest';
import { isNewTask, markSeen, MAX_SEEN, parseSeen, type SeenState } from '@/lib/crew/task-seen';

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
