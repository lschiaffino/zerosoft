/** El correo trae una invitación de calendario (.ics o text/calendar): la misma regla que lib/inbox/invite.ts. */
export function hasInvite(attachments: Array<{ name: string; type: string }> | undefined): boolean {
  return !!attachments?.some((a) => {
    const type = a.type.toLowerCase();
    return type.startsWith('text/calendar') || type === 'application/ics' || a.name.toLowerCase().endsWith('.ics');
  });
}
