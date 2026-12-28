/** La agenda de Inbox (components/inbox/InboxAgenda.tsx): el día local que se pide al servidor. */

/** El día local de `offset` días desde hoy: [00:00, 00:00 del siguiente). */
export function localDay(offset: number, now = new Date()): { from: Date; to: Date; iso: string } {
  const from = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
  const to = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset + 1);
  const iso = `${from.getFullYear()}-${String(from.getMonth() + 1).padStart(2, '0')}-${String(from.getDate()).padStart(2, '0')}`;
  return { from, to, iso };
}

/** ¿El evento de todo el día (fechas sin zona, `end` exclusivo) cubre el día local `iso` (YYYY-MM-DD)? */
export function allDayOn(allDay: { start: string; end: string }, iso: string): boolean {
  return allDay.start <= iso && iso < allDay.end;
}

/** El último día de un evento de todo el día de varios días (YYYY-MM-DD); null si dura uno solo. */
export function allDayLast(allDay: { start: string; end: string }): string | null {
  const last = new Date(Date.parse(`${allDay.end}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  return last > allDay.start ? last : null;
}
