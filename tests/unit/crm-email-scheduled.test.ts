import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createContact } from '@/lib/crm';
import { getDb } from '@/lib/db';
import { dbNow } from '@/lib/crm-email';
import { checkSendAt, isSendLaterOption, sendLaterAt, SEND_LATER_OPTIONS } from '@/lib/crm-email-schedule-shared';
import {
  cancelScheduledEmail,
  listScheduledEmails,
  processScheduledEmails,
  rescheduleEmail,
  scheduleCrmEmail,
  sendScheduledNow,
  type CrmScheduledEmailRow,
  type ScheduleEmailInput,
} from '@/lib/crm-email-scheduled';
import { emailRecordCheck } from '@/lib/crm-workflows';
import { makeUser } from './helpers';

describe('enviar más tarde: opciones rápidas', () => {
  // Jueves 17 de diciembre de 2026, 16:30 (hora local).
  const thu = new Date(2026, 11, 17, 16, 30, 12);

  it('mañana a la mañana y a la tarde, en la hora local', () => {
    expect(sendLaterAt('tomorrowMorning', thu)).toEqual(new Date(2026, 11, 18, 8, 0));
    expect(sendLaterAt('tomorrowAfternoon', thu)).toEqual(new Date(2026, 11, 18, 13, 0));
  });

  it('el lunes a la mañana es el próximo lunes; si hoy es lunes, el de la semana que viene', () => {
    expect(sendLaterAt('mondayMorning', thu)).toEqual(new Date(2026, 11, 21, 8, 0));
    expect(sendLaterAt('mondayMorning', new Date(2026, 11, 21, 7, 0))).toEqual(new Date(2026, 11, 28, 8, 0));
    expect(sendLaterAt('mondayMorning', new Date(2026, 11, 20, 23, 0))).toEqual(new Date(2026, 11, 21, 8, 0));
    // Fin de mes y de año.
    expect(sendLaterAt('tomorrowMorning', new Date(2026, 11, 31, 18, 0))).toEqual(new Date(2027, 0, 1, 8, 0));
  });

  it('ahora y elegir fecha no tienen hora propia; solo valen las opciones de la lista', () => {
    expect(sendLaterAt('now', thu)).toBeNull();
    expect(sendLaterAt('custom', thu)).toBeNull();
    for (const o of SEND_LATER_OPTIONS) expect(isSendLaterOption(o)).toBe(true);
    expect(isSendLaterOption('nextYear')).toBe(false);
    expect(isSendLaterOption(1)).toBe(false);
  });

  it('la hora tiene que ser válida, al menos un minuto en el futuro y dentro de un año', () => {
    const now = new Date('2026-12-21T12:00:00Z');
    expect(checkSendAt('mañana', now)).toEqual({ ok: false, error: 'send_at_invalid' });
    expect(checkSendAt('', now)).toEqual({ ok: false, error: 'send_at_invalid' });
    expect(checkSendAt('2026-12-21T12:00:30Z', now)).toEqual({ ok: false, error: 'send_at_past' });
    expect(checkSendAt('2026-12-20T12:00:00Z', now)).toEqual({ ok: false, error: 'send_at_past' });
    expect(checkSendAt('2028-01-01T00:00:00Z', now)).toEqual({ ok: false, error: 'send_at_too_far' });
    const ok = checkSendAt('2026-12-22T08:00:00Z', now);
    expect(ok.ok && ok.at.toISOString()).toBe('2026-12-22T08:00:00.000Z');
  });
});

describe('emails programados', () => {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function rowOf(id: string): Promise<CrmScheduledEmailRow> {
    return (await getDb().prepare('SELECT * FROM crm_scheduled_emails WHERE id = ?').get(id)) as CrmScheduledEmailRow;
  }

  async function setup(label: string) {
    const u = await makeUser(`sched-${label}`);
    const contact = await createContact(u.id, { firstName: 'Ana', email: `ana-${label}@client.test` });
    const base = (sendAt: string | Date): ScheduleEmailInput => ({
      senderId: u.id,
      fromEmail: u.email,
      recordType: 'contact',
      recordId: contact.id,
      to: `ana-${label}@client.test`,
      cc: `jefe-${label}@client.test`,
      subject: `Propuesta ${label}`,
      body: 'Va la propuesta.',
      tracking: false,
      sendAt,
    });
    return { u, contact, base };
  }

  it('se guarda para quien lo programó, y el cron lo manda cuando llega la hora (una sola vez)', async () => {
    const { u, contact, base } = await setup('cron');
    const now = new Date();
    const res = await scheduleCrmEmail(u.id, base(new Date(now.getTime() + 2 * 60_000)), now);
    if (!res.ok) throw new Error(res.error);
    expect(res.scheduled).toMatchObject({ status: 'scheduled', to: 'ana-cron@client.test', cc: 'jefe-cron@client.test', subject: 'Propuesta cron' });
    expect(await listScheduledEmails(u.id, u.id, 'contact', contact.id)).toHaveLength(1);
    // Otra persona del workspace no lo ve.
    expect(await listScheduledEmails(u.id, 'otra-persona', 'contact', contact.id)).toHaveLength(0);

    // Antes de la hora, el cron no lo toca.
    expect(await processScheduledEmails({ now })).toEqual({ sent: 0, failed: 0 });
    expect((await rowOf(res.scheduled.id)).status).toBe('scheduled');

    // Llegó la hora: sale, queda el email en el timeline del contacto y la fila como enviada.
    const later = new Date(now.getTime() + 3 * 60_000);
    const first = await processScheduledEmails({ now: later });
    expect(first.sent).toBeGreaterThanOrEqual(1);
    const row = await rowOf(res.scheduled.id);
    expect(row.status).toBe('sent');
    expect(row.email_id).toBeTruthy();
    const email = (await getDb().prepare('SELECT * FROM crm_emails WHERE id = ?').get(row.email_id)) as {
      contact_id: string;
      subject: string;
      cc_emails: string;
    };
    expect(email).toMatchObject({ contact_id: contact.id, subject: 'Propuesta cron', cc_emails: 'jefe-cron@client.test' });
    // Otra corrida no lo manda de nuevo, y ya no aparece en la lista de programados.
    await processScheduledEmails({ now: later });
    const count = (await getDb().prepare('SELECT COUNT(*) AS n FROM crm_emails WHERE user_id = ? AND subject = ?').get(u.id, 'Propuesta cron')) as { n: number };
    expect(Number(count.n)).toBe(1);
    expect(await listScheduledEmails(u.id, u.id, 'contact', contact.id)).toHaveLength(0);
  });

  it('hora en el pasado o muy lejana no se programa', async () => {
    const { u, base } = await setup('bounds');
    const now = new Date();
    expect(await scheduleCrmEmail(u.id, base(new Date(now.getTime() - 60_000)), now)).toEqual({ ok: false, error: 'send_at_past' });
    expect(await scheduleCrmEmail(u.id, base(new Date(now.getTime() + 400 * 86_400_000)), now)).toEqual({ ok: false, error: 'send_at_too_far' });
  });

  it('cambiar la hora, cancelar y mandar ya: solo quien lo programó y solo si no se está mandando', async () => {
    const { u, contact, base } = await setup('manage');
    const other = await makeUser('sched-manage-other');
    const now = new Date();
    const a = await scheduleCrmEmail(u.id, base(new Date(now.getTime() + 60 * 60_000)), now);
    const b = await scheduleCrmEmail(u.id, { ...base(new Date(now.getTime() + 2 * 60 * 60_000)), subject: 'Segundo manage' }, now);
    if (!a.ok || !b.ok) throw new Error('no se programó');

    // Cambiar la hora.
    const newAt = new Date(now.getTime() + 24 * 60 * 60_000);
    const moved = await rescheduleEmail(u.id, u.id, a.scheduled.id, newAt, now);
    expect(moved.ok && moved.scheduled.sendAt).toBe(new Date(dbNow(newAt).replace(' ', 'T') + 'Z').toISOString());
    expect(await rescheduleEmail(u.id, u.id, a.scheduled.id, new Date(now.getTime() - 1000), now)).toEqual({ ok: false, error: 'send_at_past' });
    // Otro workspace u otra persona: como si no existiera.
    expect(await rescheduleEmail(other.id, other.id, a.scheduled.id, newAt, now)).toEqual({ ok: false, error: 'not_found' });
    expect(await cancelScheduledEmail(other.id, other.id, a.scheduled.id)).toBe('not_found');
    expect(await sendScheduledNow(u.id, other.id, a.scheduled.id)).toEqual({ ok: false, error: 'not_found' });

    // Lo que se está mandando no se cancela ni se cambia.
    await getDb().prepare("UPDATE crm_scheduled_emails SET status = 'sending', claimed_at = ? WHERE id = ?").run(dbNow(), b.scheduled.id);
    expect(await cancelScheduledEmail(u.id, u.id, b.scheduled.id)).toBe('already_sending');
    expect(await rescheduleEmail(u.id, u.id, b.scheduled.id, newAt, now)).toEqual({ ok: false, error: 'already_sending' });
    expect(await sendScheduledNow(u.id, u.id, b.scheduled.id)).toEqual({ ok: false, error: 'already_sending' });
    await getDb().prepare("UPDATE crm_scheduled_emails SET status = 'scheduled', claimed_at = NULL WHERE id = ?").run(b.scheduled.id);

    // Cancelar lo saca de la lista; mandar ya lo manda en el momento.
    expect(await cancelScheduledEmail(u.id, u.id, b.scheduled.id)).toBe('ok');
    const sent = await sendScheduledNow(u.id, u.id, a.scheduled.id);
    expect(sent.ok).toBe(true);
    expect((await rowOf(a.scheduled.id)).status).toBe('sent');
    expect(await listScheduledEmails(u.id, u.id, 'contact', contact.id)).toHaveLength(0);
  });

  it('si al mandarlo el registro ya no está, queda como fallido con el motivo y un aviso; se puede descartar', async () => {
    const { u, contact, base } = await setup('fail');
    const now = new Date();
    const res = await scheduleCrmEmail(u.id, base(new Date(now.getTime() + 2 * 60_000)), now);
    if (!res.ok) throw new Error(res.error);
    await getDb().prepare('DELETE FROM crm_contacts WHERE id = ?').run(contact.id);
    await processScheduledEmails({ now: new Date(now.getTime() + 5 * 60_000) });
    const row = await rowOf(res.scheduled.id);
    expect(row.status).toBe('failed');
    expect(row.error).toBe('not_found');
    const notice = (await getDb()
      .prepare("SELECT * FROM notifications WHERE user_id = ? AND source_type = 'crm_scheduled_email' AND source_id = ?")
      .get(u.id, res.scheduled.id)) as { href: string } | undefined;
    expect(notice?.href).toBe(`/app/crm/contacts/${contact.id}?tab=activity`);
    const listed = await listScheduledEmails(u.id, u.id, 'contact', contact.id);
    expect(listed).toEqual([expect.objectContaining({ id: res.scheduled.id, status: 'failed', error: 'not_found' })]);
    expect(await cancelScheduledEmail(u.id, u.id, res.scheduled.id)).toBe('ok');
    expect(await listScheduledEmails(u.id, u.id, 'contact', contact.id)).toHaveLength(0);
  });

  it('lo que quedó a mitad de envío de una corrida cortada pasa a fallido, sin mandarse de nuevo', async () => {
    const { u, base } = await setup('stuck');
    const now = new Date();
    const res = await scheduleCrmEmail(u.id, base(new Date(now.getTime() + 2 * 60_000)), now);
    if (!res.ok) throw new Error(res.error);
    const old = dbNow(new Date(now.getTime() - 30 * 60_000));
    await getDb().prepare("UPDATE crm_scheduled_emails SET status = 'sending', claimed_at = ? WHERE id = ?").run(old, res.scheduled.id);
    await processScheduledEmails({ now: new Date(now.getTime() + 5 * 60_000) });
    expect(await rowOf(res.scheduled.id)).toMatchObject({ status: 'failed', error: 'interrupted', email_id: null });
  });

  it('antes de programar: el registro tiene que existir en el workspace y tener un contacto', async () => {
    const { u, contact } = await setup('check');
    const other = await makeUser('sched-check-other');
    expect(await emailRecordCheck(u.id, u.id, 'contact', contact.id)).toBe('ok');
    expect(await emailRecordCheck(other.id, other.id, 'contact', contact.id)).toBe('not_found');
    expect(await emailRecordCheck(u.id, u.id, 'contact', 'no-existe')).toBe('not_found');
  });
});
