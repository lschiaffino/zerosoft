/**
 * Emails de avisos de Lines, Talk, Notes y Docs cuando Resend falla. Si se puede reintentar (se cortó por tiempo,
 * Resend caído o con límite), el email sale en la próxima corrida, con la misma clave si el contenido no cambió, y el
 * aviso en la app no se repite; si Resend lo rechazó, no se reintenta; lo que salió no sale dos veces. Los reintentos
 * pasan por los mismos chequeos (tarea hecha, nota en la papelera, recordatorio movido: ya no sale).
 *
 * El cron mira todas las filas de la base compartida de los tests: cada test mira solo sus destinatarios.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import type { SendEmailResult } from '@/lib/email';
import { connectNumber, createNumber, getNumberRowById, ingestEvents, updateSettings } from '@/lib/groups';
import { resetFakeProvider } from '@/lib/groups-provider-fake';
import { createTicket, markBreachedTickets } from '@/lib/groups-tickets';
import { createGroupTask, fireTaskReminders, updateGroupTask } from '@/lib/groups-tasks';
import { addMember, createTeam } from '@/lib/teams';
import { createChannel, postMessage, type TalkActor } from '@/lib/talk';
import { notifyForMessage, sendTalkEmails } from '@/lib/talk-notify';
import { createNote, trashNote, type NoteOwner } from '@/lib/notes';
import { fireNoteReminders, setNoteReminder } from '@/lib/notes-reminders';
import { createDocPage, getDocPageRow, updateDocPage } from '@/lib/docs';
import { dateMentionHtml } from '@/lib/docs-dates';
import type { DocsBlock } from '@/lib/docs-types';
import { fireDocReminders } from '@/lib/docs-reminders';
import { fireVerificationExpiry, verifyDocPage } from '@/lib/docs-verify';
import { EMAIL_RETRY_MS, emailBatchStops, emailRetryAfterFailure, emailRetryDelayMs, parseEmailRetry, withinEmailRetry } from '@/lib/email-retry';
import { makeUser } from './helpers';

type Sent = { to: string; subject: string; text: string; idempotencyKey?: string };
const mail = vi.hoisted(() => ({
  sent: [] as Sent[],
  tried: [] as Sent[],
  fail: null as ((to: string) => SendEmailResult | null) | null,
}));
vi.mock('@/lib/email', async (orig) => ({
  ...(await orig<typeof import('@/lib/email')>()),
  sendEmail: async (opts: Sent): Promise<SendEmailResult> => {
    mail.tried.push(opts);
    const failed = mail.fail?.(opts.to);
    if (failed) return failed;
    mail.sent.push(opts);
    return { ok: true, provider: 'resend' };
  },
}));

const TIMEOUT: SendEmailResult = { ok: false, provider: 'resend', error: 'resend_timeout', code: 'timeout', retryable: true };
const PROVIDER: SendEmailResult = { ok: false, provider: 'resend', error: 'resend_500', status: 500, code: 'provider', retryable: true };
const REJECTED: SendEmailResult = { ok: false, provider: 'resend', error: 'invalid', status: 422, code: 'rejected', retryable: false };

const triedTo = (to: string) => mail.tried.filter((m) => m.to === to);
const sentTo = (to: string) => mail.sent.filter((m) => m.to === to);
const failFor = (to: string, res: SendEmailResult) => {
  mail.fail = (addr) => (addr === to ? res : null);
};
const minutes = (base: Date, n: number) => new Date(base.getTime() + n * 60_000);

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  resetFakeProvider();
  mail.sent = [];
  mail.tried = [];
  mail.fail = null;
});

describe('lib/email-retry', () => {
  it('se reintenta hasta un día después del primer intento', () => {
    const now = new Date();
    expect(withinEmailRetry(new Date(now.getTime() - 60_000).toISOString(), now)).toBe(true);
    expect(withinEmailRetry(new Date(now.getTime() - EMAIL_RETRY_MS - 1).toISOString(), now)).toBe(false);
    expect(withinEmailRetry('no es una fecha', now)).toBe(false);
    expect(parseEmailRetry('{"since":"2026-01-01T00:00:00.000Z","for":"x"}')).toEqual({ since: '2026-01-01T00:00:00.000Z', for: 'x' });
    expect(parseEmailRetry('roto')).toBeNull();
    expect(parseEmailRetry(null)).toBeNull();
  });

  it('cada reintento más espaciado: 1, 5, 15 y 60 minutos, después cada 2 horas', () => {
    expect([1, 2, 3, 4, 5, 9].map((n) => emailRetryDelayMs(n) / 60_000)).toEqual([1, 5, 15, 60, 120, 120]);
    const now = new Date('2026-01-01T00:00:00.000Z');
    const first = emailRetryAfterFailure({ since: now.toISOString() }, now);
    expect(first).toMatchObject({ n: 1, next: '2026-01-01T00:01:00.000Z' });
    expect(emailRetryAfterFailure(first, new Date('2026-01-01T00:01:00.000Z'))).toMatchObject({ n: 2, next: '2026-01-01T00:06:00.000Z', since: now.toISOString() });
  });

  it('la tanda corta con Resend sin contestar, sin red o con su límite; con un 5xx o un rechazo sigue', () => {
    expect(emailBatchStops(TIMEOUT)).toBe(true);
    expect(emailBatchStops({ ok: false, code: 'network', retryable: true })).toBe(true);
    expect(emailBatchStops({ ok: false, code: 'rate_limited', retryable: true })).toBe(true);
    expect(emailBatchStops({ ok: false, code: 'rate_limited', retryable: true, retryAfter: 3600 })).toBe(true);
    expect(emailBatchStops({ ok: false, code: 'rate_limited', retryable: true, retryAfter: 1 })).toBe(true);
    expect(emailBatchStops(PROVIDER)).toBe(false);
    expect(emailBatchStops(REJECTED)).toBe(false);
  });
});

// ---------- Lines ----------

async function linesSetup(label: string) {
  const user = await makeUser(label);
  const n = await createNumber(user.id, user.id, { provider: 'fake' });
  await connectNumber(user.id, n.id);
  const s = (globalThis as unknown as { __groupsFake: Map<string, { connectedAt: number | null }> }).__groupsFake.get(n.id);
  if (s) s.connectedAt = Date.now() - 5000;
  const row = (await getNumberRowById(n.id))!;
  const pid = `120363${String(Math.floor(Math.random() * 1e12)).padStart(12, '0')}@g.us`;
  await ingestEvents(row, [
    { type: 'message', chatId: pid, isGroup: true, fromMe: false, senderPhone: '5491100000000', senderName: 'Cliente', providerMessageId: `${label}-m1`, body: 'Mensaje de prueba' },
  ]);
  const chat = (await getDb().prepare('SELECT id FROM groups_chats WHERE user_id = ? AND provider_chat_id = ?').get(user.id, pid)) as { id: string };
  return { user, chatId: chat.id };
}

async function groupsReminderNotices(taskId: string): Promise<number> {
  const r = (await getDb().prepare("SELECT COUNT(*) AS n FROM notifications WHERE type = 'groups_reminder' AND source_id = ?").get(taskId)) as { n: number };
  return Number(r.n);
}

describe('Lines: recordatorio de una tarea', () => {
  it('un corte por tiempo: el aviso en la app sale una vez y el email en el próximo minuto, con la misma clave', async () => {
    const { user, chatId } = await linesSetup('rty-task');
    const now = new Date();
    const task = await createGroupTask(user.id, user.id, { chatId, title: 'Llamar', dueAt: minutes(now, 30).toISOString(), locale: 'es' });
    const at = minutes(now, 31);
    failFor(user.email, TIMEOUT);
    await fireTaskReminders({ now: at });
    expect(triedTo(user.email)).toHaveLength(1);
    expect(sentTo(user.email)).toHaveLength(0);
    expect(await groupsReminderNotices(task.id)).toBe(1);
    const key = triedTo(user.email)[0].idempotencyKey;
    expect(key).toMatch(/^lines-task-reminder\//);

    mail.fail = null;
    await fireTaskReminders({ now: minutes(at, 1) });
    expect(sentTo(user.email)).toHaveLength(1);
    expect(sentTo(user.email)[0].idempotencyKey).toBe(key);
    // El aviso en la app no se repite; y el email no sale otra vez.
    expect(await groupsReminderNotices(task.id)).toBe(1);
    await fireTaskReminders({ now: minutes(at, 2) });
    expect(sentTo(user.email)).toHaveLength(1);
  });

  it('lo que Resend rechaza no se reintenta; una tarea hecha tampoco recibe el reintento', async () => {
    const { user, chatId } = await linesSetup('rty-task-rej');
    const now = new Date();
    await createGroupTask(user.id, user.id, { chatId, title: 'Rechazada', dueAt: minutes(now, 30).toISOString() });
    const at = minutes(now, 31);
    failFor(user.email, REJECTED);
    await fireTaskReminders({ now: at });
    mail.fail = null;
    await fireTaskReminders({ now: minutes(at, 1) });
    expect(triedTo(user.email)).toHaveLength(1);
    expect(sentTo(user.email)).toHaveLength(0);

    // Falla que se puede reintentar, pero la tarea se completa antes del reintento.
    const other = await createGroupTask(user.id, user.id, { chatId, title: 'Hecha', dueAt: minutes(now, 40).toISOString() });
    failFor(user.email, PROVIDER);
    await fireTaskReminders({ now: minutes(now, 41) });
    expect(triedTo(user.email)).toHaveLength(2);
    await updateGroupTask(user.id, other.id, { done: true });
    mail.fail = null;
    await fireTaskReminders({ now: minutes(now, 42) });
    expect(sentTo(user.email)).toHaveLength(0);
    const left = (await getDb().prepare('SELECT email_retry FROM groups_tasks WHERE id = ?').get(other.id)) as { email_retry: string | null };
    expect(left.email_retry).toBeNull();
  });
});

describe('Lines: email de SLA vencido', () => {
  it('a quien no le salió se le manda en el próximo minuto, sin repetir a los demás ni los avisos en la app', async () => {
    const { user, chatId } = await linesSetup('rty-sla');
    const extraA = `rty-sla-a-${crypto.randomUUID().slice(0, 6)}@example.test`;
    const extraB = `rty-sla-b-${crypto.randomUUID().slice(0, 6)}@example.test`;
    await updateSettings(user.id, { slaEmail: true, slaEmailAssignee: true, slaEmailAdmins: false, slaEmailExtra: [extraA, extraB], locale: 'en' });
    const { ticket } = await createTicket(user.id, user.id, { chatId, title: 'Down', priority: 'urgent', assigneeId: user.id });
    const later = new Date(Date.now() + 2 * 3600_000);
    // Resend no contesta para el primer extra: el siguiente espera al próximo minuto (no se intenta).
    failFor(extraA, TIMEOUT);
    await markBreachedTickets(later);
    expect(sentTo(user.email)).toHaveLength(1);
    expect(triedTo(extraA)).toHaveLength(1);
    expect(triedTo(extraB)).toHaveLength(0);
    const key = triedTo(extraA)[0].idempotencyKey;

    mail.fail = null;
    await markBreachedTickets(minutes(later, 1));
    expect(sentTo(user.email)).toHaveLength(1);
    expect(sentTo(extraA)).toHaveLength(1);
    expect(sentTo(extraA)[0].idempotencyKey).toBe(key);
    expect(sentTo(extraB)).toHaveLength(1);
    const notices = (await getDb().prepare("SELECT COUNT(*) AS n FROM notifications WHERE type = 'groups_sla' AND source_id = ?").get(ticket.id)) as { n: number };
    expect(Number(notices.n)).toBe(1);
    await markBreachedTickets(minutes(later, 2));
    expect(mail.sent.filter((m) => [user.email, extraA, extraB].includes(m.to))).toHaveLength(3);
  });

  it('un destinatario rechazado no se reintenta', async () => {
    const { user, chatId } = await linesSetup('rty-sla-rej');
    const extra = `rty-sla-r-${crypto.randomUUID().slice(0, 6)}@example.test`;
    await updateSettings(user.id, { slaEmail: true, slaEmailAssignee: false, slaEmailAdmins: false, slaEmailExtra: [extra], locale: 'en' });
    const { ticket } = await createTicket(user.id, user.id, { chatId, title: 'Rejected', priority: 'urgent' });
    const later = new Date(Date.now() + 2 * 3600_000);
    failFor(extra, REJECTED);
    await markBreachedTickets(later);
    mail.fail = null;
    await markBreachedTickets(minutes(later, 1));
    expect(triedTo(extra)).toHaveLength(1);
    expect(sentTo(extra)).toHaveLength(0);
    const row = (await getDb().prepare('SELECT email_retry FROM groups_tickets WHERE id = ?').get(ticket.id)) as { email_retry: string | null };
    expect(row.email_retry).toBeNull();
  });
});

// ---------- Talk ----------

async function talkSetup(label: string) {
  const owner = await makeUser(`${label}-owner`);
  const ana = await makeUser(`${label}-ana`);
  const bob = await makeUser(`${label}-bob`);
  const team = await createTeam(owner.id, `${label} team`);
  await addMember(team.id, ana.id);
  await addMember(team.id, bob.id);
  const a: TalkActor = { workspaceId: owner.id, personId: ana.id, role: 'member', teamId: team.id };
  const channel = await createChannel(a, { name: `${label}-ch`, kind: 'public', memberIds: [bob.id] });
  return { a, bob, channel };
}

describe('Talk: email de una mención', () => {
  it('un corte por tiempo vuelve a la cola y sale el próximo minuto con la misma clave; después no se repite', async () => {
    const { a, bob, channel } = await talkSetup('rty-talk');
    const r = await postMessage(a, { channelId: channel.id, body: `ping <@${bob.id}>` });
    await notifyForMessage(a, r.row, r.channel);
    const at = new Date(Date.now() + 10 * 60_000);
    failFor(bob.email, TIMEOUT);
    await sendTalkEmails({ now: at });
    expect(triedTo(bob.email)).toHaveLength(1);
    const key = triedTo(bob.email)[0].idempotencyKey;
    expect(key).toMatch(/^talk-email\//);
    mail.fail = null;
    await sendTalkEmails({ now: minutes(at, 1) });
    expect(sentTo(bob.email)).toHaveLength(1);
    expect(sentTo(bob.email)[0].idempotencyKey).toBe(key);
    await sendTalkEmails({ now: minutes(at, 2) });
    expect(sentTo(bob.email)).toHaveLength(1);
  });

  it('lo rechazado no vuelve a la cola; lo que falla se reintenta cada vez más espaciado y hasta un día', async () => {
    const { a, bob, channel } = await talkSetup('rty-talk-rej');
    const r = await postMessage(a, { channelId: channel.id, body: `hola <@${bob.id}>` });
    await notifyForMessage(a, r.row, r.channel);
    const at = new Date(Date.now() + 10 * 60_000);
    failFor(bob.email, REJECTED);
    await sendTalkEmails({ now: at });
    mail.fail = null;
    await sendTalkEmails({ now: minutes(at, 1) });
    expect(triedTo(bob.email)).toHaveLength(1);
    expect(sentTo(bob.email)).toHaveLength(0);

    const r2 = await postMessage(a, { channelId: channel.id, body: `otra <@${bob.id}>` });
    await notifyForMessage(a, r2.row, r2.channel);
    failFor(bob.email, PROVIDER);
    const t2 = minutes(at, 5);
    await sendTalkEmails({ now: t2 });
    // Cada vez más espaciado: al minuto toca, a los 30 segundos de la segunda falla todavía no.
    await sendTalkEmails({ now: minutes(t2, 1) });
    expect(triedTo(bob.email)).toHaveLength(3);
    await sendTalkEmails({ now: new Date(minutes(t2, 1).getTime() + 30_000) });
    expect(triedTo(bob.email)).toHaveLength(3);
    // Pasado un día desde el primer intento, ya no sale.
    mail.fail = null;
    await sendTalkEmails({ now: new Date(t2.getTime() + EMAIL_RETRY_MS + 60_000) });
    expect(triedTo(bob.email)).toHaveLength(3);
    expect(sentTo(bob.email)).toHaveLength(0);
  });
});

// ---------- Notes ----------

async function notesSetup(label: string) {
  const boss = await makeUser(label);
  const owner: NoteOwner = { workspaceId: boss.id, personId: boss.id };
  return { boss, owner };
}

async function noteNotices(userId: string, noteId: string): Promise<number> {
  const r = (await getDb().prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND type = 'note_reminder' AND source_id = ?").get(userId, noteId)) as { n: number };
  return Number(r.n);
}

describe('Notes: recordatorio', () => {
  it('un corte por tiempo: el email sale en el próximo minuto sin repetir la campana; rechazado no se reintenta', async () => {
    const { boss, owner } = await notesSetup('rty-note');
    const note = await createNote(owner, { title: 'Llamar' });
    const at = minutes(new Date(), 30);
    await setNoteReminder(owner, note.id, { at: at.toISOString(), locale: 'en' });
    failFor(boss.email, TIMEOUT);
    expect(await fireNoteReminders({ now: minutes(at, 1) })).toBeGreaterThanOrEqual(1);
    const key = triedTo(boss.email)[0].idempotencyKey;
    expect(key).toMatch(/^note-reminder\//);
    mail.fail = null;
    await fireNoteReminders({ now: minutes(at, 2) });
    expect(sentTo(boss.email)).toHaveLength(1);
    expect(sentTo(boss.email)[0].idempotencyKey).toBe(key);
    expect(await noteNotices(boss.id, note.id)).toBe(1);
    await fireNoteReminders({ now: minutes(at, 3) });
    expect(sentTo(boss.email)).toHaveLength(1);

    const rejected = await createNote(owner, { title: 'Rechazado' });
    await setNoteReminder(owner, rejected.id, { at: minutes(at, 10).toISOString(), locale: 'en' });
    failFor(boss.email, REJECTED);
    await fireNoteReminders({ now: minutes(at, 11) });
    mail.fail = null;
    await fireNoteReminders({ now: minutes(at, 12) });
    expect(triedTo(boss.email)).toHaveLength(3);
    expect(sentTo(boss.email)).toHaveLength(1);
  });

  it('una nota que pasó a la papelera no recibe el reintento', async () => {
    const { boss, owner } = await notesSetup('rty-note-trash');
    const note = await createNote(owner, { title: 'A la papelera' });
    const at = minutes(new Date(), 30);
    await setNoteReminder(owner, note.id, { at: at.toISOString() });
    failFor(boss.email, PROVIDER);
    await fireNoteReminders({ now: minutes(at, 1) });
    await trashNote(owner, note.id);
    mail.fail = null;
    await fireNoteReminders({ now: minutes(at, 2) });
    expect(triedTo(boss.email)).toHaveLength(1);
    expect(sentTo(boss.email)).toHaveLength(0);
  });
});

// ---------- Docs ----------

const para = (content: string): DocsBlock => ({ id: crypto.randomUUID(), type: 'paragraph', content });

async function docNotices(userId: string, pageId: string): Promise<number> {
  const r = (await getDb().prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND type = 'docs_reminder' AND source_id = ?").get(userId, pageId)) as { n: number };
  return Number(r.n);
}

describe('Docs: recordatorio de una mención de fecha', () => {
  it('un corte por tiempo: el email sale en el próximo minuto sin repetir la campana; rechazado no se reintenta', async () => {
    const owner = await makeUser('rty-doc');
    const page = await createDocPage(owner.id, { title: 'Con recordatorio' });
    const at = minutes(new Date(), 30);
    const mention = (rid: string, when: Date) => dateMentionHtml({ date: when.toISOString().slice(0, 10), remindAt: when.toISOString(), rid, label: 'x' });
    await updateDocPage(owner.id, page.id, { content: [para(`Llamar ${mention('rid-rty00001', at)}`)] }, { actorId: owner.id, locale: 'en' });
    failFor(owner.email, TIMEOUT);
    await fireDocReminders({ now: minutes(at, 1) });
    expect(triedTo(owner.email)).toHaveLength(1);
    const key = triedTo(owner.email)[0].idempotencyKey;
    expect(key).toMatch(/^docs-reminder\//);
    mail.fail = null;
    await fireDocReminders({ now: minutes(at, 2) });
    expect(sentTo(owner.email)).toHaveLength(1);
    expect(sentTo(owner.email)[0].idempotencyKey).toBe(key);
    expect(await docNotices(owner.id, page.id)).toBe(1);
    await fireDocReminders({ now: minutes(at, 3) });
    expect(sentTo(owner.email)).toHaveLength(1);

    const other = await createDocPage(owner.id, { title: 'Rechazado' });
    await updateDocPage(owner.id, other.id, { content: [para(`Otro ${mention('rid-rty00002', minutes(at, 10))}`)] }, { actorId: owner.id, locale: 'en' });
    failFor(owner.email, REJECTED);
    await fireDocReminders({ now: minutes(at, 11) });
    mail.fail = null;
    await fireDocReminders({ now: minutes(at, 12) });
    expect(triedTo(owner.email)).toHaveLength(3);
    expect(sentTo(owner.email)).toHaveLength(1);
  });
});

describe('Docs: verificación vencida', () => {
  it('un corte por tiempo: el email sale en la próxima corrida; verificar de nuevo cancela el reintento', async () => {
    const owner = await makeUser('rty-verify');
    const page = await createDocPage(owner.id, { title: 'Onboarding' });
    const row = (await getDocPageRow(page.id))!;
    await verifyDocPage(row, owner.id, 7, null, 'en', new Date(Date.now() - 10 * 86_400_000));
    const t0 = new Date();
    failFor(owner.email, TIMEOUT);
    await fireVerificationExpiry({ now: t0 });
    expect(triedTo(owner.email)).toHaveLength(1);
    const key = triedTo(owner.email)[0].idempotencyKey;
    mail.fail = null;
    await fireVerificationExpiry({ now: minutes(t0, 1) });
    expect(sentTo(owner.email)).toHaveLength(1);
    expect(sentTo(owner.email)[0].idempotencyKey).toBe(key);
    const notices = (await getDb().prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND source_id = ?').get(owner.id, page.id)) as { n: number };
    expect(Number(notices.n)).toBe(1);
    await fireVerificationExpiry({ now: minutes(t0, 2) });
    expect(sentTo(owner.email)).toHaveLength(1);

    // Otra vez vencida, falla, y se verifica antes del reintento: no sale.
    const second = await createDocPage(owner.id, { title: 'Runbook' });
    await verifyDocPage((await getDocPageRow(second.id))!, owner.id, 7, null, 'en', new Date(Date.now() - 10 * 86_400_000));
    failFor(owner.email, PROVIDER);
    await fireVerificationExpiry({ now: minutes(t0, 10) });
    expect(triedTo(owner.email)).toHaveLength(3);
    await verifyDocPage((await getDocPageRow(second.id))!, owner.id, 30, null, 'en');
    mail.fail = null;
    await fireVerificationExpiry({ now: minutes(t0, 12) });
    expect(sentTo(owner.email)).toHaveLength(1);
  });
});
