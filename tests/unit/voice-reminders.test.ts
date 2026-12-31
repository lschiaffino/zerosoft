import { describe, expect, it } from 'vitest';
import { dueEvent, reminderStale, REMINDER_LATE_MS } from '@/lib/voice-reminders';
import type { VoiceCalendarEvent } from '@/lib/voice-types';

const NOW = Date.UTC(2030, 0, 10, 12, 0, 0);
const MIN = 60_000;

function ev(key: string, startsInMs: number): VoiceCalendarEvent {
  const starts = new Date(NOW + startsInMs);
  return {
    key,
    provider: 'cal',
    title: key,
    startsAt: starts.toISOString(),
    endsAt: new Date(starts.getTime() + 30 * MIN).toISOString(),
    attendees: [],
    meetingUrl: null,
    sessionId: null,
  };
}

describe('Voice: aviso antes de una reunión', () => {
  it('avisa la que empieza dentro de los minutos elegidos y no la que falta más', () => {
    expect(dueEvent([ev('later', 10 * MIN), ev('soon', 90_000)], NOW, 2, [])?.key).toBe('soon');
    expect(dueEvent([ev('later', 10 * MIN)], NOW, 2, [])).toBeNull();
  });

  it('una reunión que ya avisó no vuelve a avisar', () => {
    const e = ev('soon', MIN);
    expect(dueEvent([e], NOW, 2, [`${e.key}@${e.startsAt}`])).toBeNull();
  });

  it('una reunión empezada hace poco todavía avisa; pasados 5 minutos ya no', () => {
    expect(dueEvent([ev('started', -2 * MIN)], NOW, 2, [])?.key).toBe('started');
    expect(dueEvent([ev('old', -6 * MIN)], NOW, 2, [])).toBeNull();
  });

  it('el aviso abierto vence a los 5 minutos de empezada la reunión', () => {
    const starts = new Date(NOW).toISOString();
    expect(reminderStale(starts, NOW + REMINDER_LATE_MS)).toBe(false);
    expect(reminderStale(starts, NOW + REMINDER_LATE_MS + 1)).toBe(true);
    expect(reminderStale(starts, NOW - MIN)).toBe(false);
  });
});
