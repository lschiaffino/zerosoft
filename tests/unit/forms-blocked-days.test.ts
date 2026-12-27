import { describe, expect, it } from 'vitest';
import { checkAnswer, isBlockedDay, weekdayOf } from '@/lib/forms/engine';
import { questionSchema, type Question } from '@/lib/forms/types';

describe('blocked weekdays on date questions', () => {
  it('reads the weekday with 0 as Sunday', () => {
    expect(weekdayOf('2026-12-20')).toBe(0);
    expect(weekdayOf('2026-12-21')).toBe(1);
    expect(weekdayOf('2026-12-26')).toBe(6);
  });

  it('flags only the chosen days', () => {
    const q = { blockedDays: [0, 6] };
    expect(isBlockedDay(q, '2026-12-19')).toBe(true);
    expect(isBlockedDay(q, '2026-12-20')).toBe(true);
    expect(isBlockedDay(q, '2026-12-21')).toBe(false);
    expect(isBlockedDay({}, '2026-12-20')).toBe(false);
  });

  it('accepts weekday numbers 0-6 and rejects the rest', () => {
    const base = { id: 'q_d', ref: 'day', type: 'date', title: 'Day' };
    expect(questionSchema.safeParse({ ...base, blockedDays: [0, 6] }).success).toBe(true);
    expect(questionSchema.safeParse({ ...base, blockedDays: [7] }).success).toBe(false);
    expect(questionSchema.safeParse({ ...base, blockedDays: [0, 1, 2, 3, 4, 5, 6] }).success).toBe(false);
  });

  it('rejects a blocked day when checking an answer', () => {
    const q = questionSchema.parse({ id: 'q_d', ref: 'day', type: 'date', title: 'Day', blockedDays: [0, 6] }) as Question;
    expect(checkAnswer(q, '2026-12-20')).toEqual({ error: 'day_blocked' });
    expect(checkAnswer(q, '2026-12-21')).toEqual({ value: '2026-12-21' });
  });
});
