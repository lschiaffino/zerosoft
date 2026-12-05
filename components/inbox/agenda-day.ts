/** La agenda de Inbox (components/inbox/InboxAgenda.tsx): el día local que se pide al servidor. */

/** El día local de `offset` días desde hoy: [00:00, 00:00 del siguiente). */
export function localDay(offset: number, now = new Date()): { from: Date; to: Date; iso: string } {
  const from = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
  const to = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset + 1);
  const iso = `${from.getFullYear()}-${String(from.getMonth() + 1).padStart(2, '0')}-${String(from.getDate()).padStart(2, '0')}`;
  return { from, to, iso };
}
