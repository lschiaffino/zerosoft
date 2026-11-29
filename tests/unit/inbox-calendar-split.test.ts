/**
 * Inbox, división Calendario (como el split de Superhuman): los correos con una invitación de calendario (un adjunto
 * .ics o text/calendar, también la invitación puesta en el cuerpo sin nombre de archivo) y nada más. Datos inventados.
 */
import { describe, expect, it } from 'vitest';
import { parseGmailMessage } from '@/lib/gmail';
import { applyThreadAction, createAccount, listThreads } from '@/lib/inbox/core';
import { applyGmailThread } from '@/lib/inbox/gmail';
import { isInboxView } from '@/lib/inbox/types';
import { makeUser } from './helpers';

const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64url');

const mail = (thread: string, attachments?: Array<{ part: string; name: string; type: string; size: number }>) => ({
  id: `${thread}-m1`,
  threadId: thread,
  labelIds: ['INBOX'],
  subject: 'Asunto',
  from: `Persona <${thread}@example.test>`,
  to: 'me@example.test',
  cc: '',
  messageId: `<${thread}@x>`,
  inReplyTo: '',
  references: '',
  snippet: '',
  text: 'cuerpo',
  html: '',
  internalDate: '2026-11-20T10:00:00.000Z',
  ...(attachments ? { attachments } : {}),
});

describe('Inbox: división Calendario', () => {
  it('una invitación puesta en el cuerpo (text/calendar sin nombre) se lista como invite.ics; el texto sigue', () => {
    const m = parseGmailMessage({
      id: 'm1',
      threadId: 't1',
      payload: {
        mimeType: 'multipart/mixed',
        parts: [
          {
            partId: '0',
            mimeType: 'multipart/alternative',
            parts: [
              { partId: '0.0', mimeType: 'text/plain', body: { data: b64('Reunión el jueves') } },
              { partId: '0.1', mimeType: 'text/calendar', body: { data: b64('BEGIN:VCALENDAR\r\nMETHOD:REQUEST\r\nEND:VCALENDAR'), size: 44 } },
            ],
          },
        ],
      },
    });
    expect(m.text).toBe('Reunión el jueves');
    expect(m.attachments).toEqual([{ part: '0.1', name: 'invite.ics', type: 'text/calendar', size: 44 }]);
  });

  it('lista solo los correos con invitación (por tipo o por .ics), en la bandeja, y archivarlo lo saca', async () => {
    expect(isInboxView('calendar')).toBe(true);
    const u = await makeUser('cal');
    const a = await createAccount(u.id, { kind: 'gmail', provider: 'google', address: 'me@example.test' });
    const byType = await applyGmailThread(a, 'inv-type', [mail('inv-type', [{ part: '1', name: 'invite.ics', type: 'text/calendar', size: 900 }])]);
    const byName = await applyGmailThread(a, 'inv-name', [mail('inv-name', [{ part: '2', name: 'Reunión.ICS', type: 'application/octet-stream', size: 900 }])]);
    await applyGmailThread(a, 'pdf', [mail('pdf', [{ part: '1', name: 'contrato.pdf', type: 'application/pdf', size: 900 }])]);
    await applyGmailThread(a, 'plain', [mail('plain')]);

    const ids = async () => (await listThreads(u.id, { view: 'calendar' })).map((t) => t.id).sort();
    expect(await ids()).toEqual([byType!.id, byName!.id].sort());
    // Los demás correos siguen en Correo.
    expect((await listThreads(u.id, { view: 'email' })).length).toBe(4);

    await applyThreadAction(u.id, [byName!.id], { action: 'archive' });
    expect(await ids()).toEqual([byType!.id]);

    // De otra persona no se ve nada.
    const other = await makeUser('cal-otra');
    expect(await listThreads(other.id, { view: 'calendar' })).toEqual([]);
  });
});
