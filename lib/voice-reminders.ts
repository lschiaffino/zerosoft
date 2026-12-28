import type { VoiceCalendarEvent } from './voice-types';

/** Una reunión que empezó hace menos de esto todavía avisa; después el aviso se va solo. */
export const REMINDER_LATE_MS = 5 * 60_000;

/** El aviso de esta reunión ya no sirve: empezó hace más de REMINDER_LATE_MS. */
export function reminderStale(startsAt: string, now: number): boolean {
  return now - Date.parse(startsAt) > REMINDER_LATE_MS;
}

/** Primera reunión que toca avisar: empieza dentro de `minutes`, no está vencida y no se avisó todavía. */
export function dueEvent(events: VoiceCalendarEvent[], now: number, minutes: number, reminded: string[]): VoiceCalendarEvent | null {
  return (
    events.find((e) => {
      const starts = Date.parse(e.startsAt);
      return starts - now <= minutes * 60_000 && !reminderStale(e.startsAt, now) && !reminded.includes(`${e.key}@${e.startsAt}`);
    }) ?? null
  );
}
