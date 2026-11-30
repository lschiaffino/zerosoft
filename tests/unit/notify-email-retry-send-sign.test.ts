/**
 * Send y Sign cuando Resend falla.
 * - Send, código de verificación: si el email nuevo no sale, el código anterior sigue andando y el nuevo no; si sale,
 *   los anteriores dejan de servir. La ruta contesta 502.
 * - Send, "alguien está leyendo": la campana sale una vez; el email que no salió y se puede reintentar lo manda el
 *   cron con la misma clave, solo a quien le falta; rechazado no se reintenta.
 * - Sign: una invitación que no salió no cuenta como enviada (el destinatario sigue en 'created') y la reintenta el
 *   cron; si no se reintenta más, quien envió se entera; un recordatorio que no salió vuelve a quedar pendiente; el
 *   orden de firma no cambia; abrir el link cuenta como avisado; dos avisos a la vez mandan el mismo link.
 *
 * Los crons miran todas las filas de la base compartida de los tests: cada test mira solo sus destinatarios.
 * Datos inventados.
 */
import os from 'os';
import path from 'path';
import { PDFDocument } from 'pdf-lib';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb, upsertUser } from '@/lib/db';
import type { SendEmailResult } from '@/lib/email';
import { ensureWorkspace } from '@/lib/workspace';
import { createLink, type LinkRow } from '@/lib/send/core';
import type { SendActor } from '@/lib/send/types';
import { createSession, flushAlertDigests, markPageView, recordPing, retryReadingAlerts, sendEmailCode, submitEmail, verifyEmailCode } from '@/lib/send/viewer';
import { addMember } from '@/lib/teams';
import { createEnvelope, getEnvelopeRow, listRecipients, recipientToken, remindEnvelope, saveFields, saveRecipients, sendEnvelope, setDocument } from '@/lib/sign/core';
import type { SignActor } from '@/lib/sign/types';
import { markViewed, resolveToken, runSignCron } from '@/lib/sign/signing';
import { makeUser } from './helpers';

process.env.UPLOADS_DIR = path.join(os.tmpdir(), `zs-notify-retry-ss-${process.pid}`);

type Sent = { to: string; subject: string; text: string; idempotencyKey?: string };
const mail = vi.hoisted(() => ({
  sent: [] as Sent[],
  tried: [] as Sent[],
  fail: null as ((to: string) => SendEmailResult | null) | null,
  before: null as ((opts: { to: string }) => Promise<void>) | null,
}));
vi.mock('@/lib/email', async (orig) => ({
  ...(await orig<typeof import('@/lib/email')>()),
  sendEmail: async (opts: Sent): Promise<SendEmailResult> => {
    mail.tried.push(opts);
    if (mail.before) await mail.before(opts);
    const failed = mail.fail?.(opts.to);
    if (failed) return failed;
    mail.sent.push(opts);
    return { ok: true, provider: 'resend' };
  },
}));

/** El cron, un rato después (no toca una invitación que se está mandando ahora). */
const later = () => new Date(Date.now() + 3 * 60_000);

const TIMEOUT: SendEmailResult = { ok: false, provider: 'resend', error: 'resend_timeout', code: 'timeout', retryable: true };
const PROVIDER: SendEmailResult = { ok: false, provider: 'resend', error: 'resend_500', status: 500, code: 'provider', retryable: true };
const REJECTED: SendEmailResult = { ok: false, provider: 'resend', error: 'invalid', status: 422, code: 'rejected', retryable: false };

const triedTo = (to: string) => mail.tried.filter((m) => m.to === to);
const sentTo = (to: string) => mail.sent.filter((m) => m.to === to);
const failFor = (to: string, res: SendEmailResult) => {
  mail.fail = (addr) => (addr === to ? res : null);
};
const uid = () => Math.random().toString(36).slice(2, 10);

beforeEach(() => {
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  mail.sent = [];
  mail.tried = [];
  mail.fail = null;
  mail.before = null;
});

// ---------- Send ----------

const BROWSER = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const meta = { headers: new Headers({ 'user-agent': BROWSER }), ua: BROWSER };

async function sendSetup(label: string) {
  const owner = await makeUser(label);
  const actor: SendActor = { ws: owner.id, person: owner.id, admin: true, email: owner.email ?? '', name: 'Owner' };
  const docId = `sd_${label}_${uid()}`;
  const versionId = `sv_${label}_${uid()}`;
  const ts = new Date().toISOString();
  const db = getDb();
  await db
    .prepare("INSERT INTO send_documents (id, workspace_id, owner_id, title, sharing, created_at, updated_at) VALUES (?, ?, ?, ?, 'private', ?, ?)")
    .run(docId, owner.id, owner.id, 'Pitch', ts, ts);
  await db
    .prepare(
      "INSERT INTO send_versions (id, document_id, workspace_id, n, kind, name, mime, status, page_count, rendered_count, created_by, created_at) VALUES (?, ?, ?, 1, 'pdf', 'pitch.pdf', 'application/pdf', 'ready', 2, 2, ?, ?)",
    )
    .run(versionId, docId, owner.id, owner.id, ts);
  await db.prepare('UPDATE send_documents SET current_version_id = ? WHERE id = ?').run(versionId, docId);
  const link = await createLink(actor, { documentId: docId }, { name: 'Acme' });
  return { owner, docId, versionId, link };
}

/** Una visita nueva de una sesión que lleva un rato abierta: crea la visita y dispara el aviso. */
async function visit(link: LinkRow, docId: string, versionId: string): Promise<string> {
  const { session } = await createSession(link);
  await getDb().prepare('UPDATE send_sessions SET created_at = ? WHERE id = ?').run(new Date(Date.now() - 60_000).toISOString(), session.id);
  const fresh = { ...session, created_at: new Date(Date.now() - 60_000).toISOString() };
  await markPageView(fresh, versionId, 1);
  const { visitId } = await recordPing(link, fresh, { documentId: docId, versionId, deltas: [{ page: 1, seconds: 10 }] }, meta);
  expect(visitId).toBeTruthy();
  return visitId!;
}

async function readingNotices(userId: string, visitId: string): Promise<number> {
  const r = (await getDb().prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND source_type = 'send_visit' AND source_id = ?").get(userId, visitId)) as { n: number };
  return Number(r.n);
}

describe('Send: aviso de lectura', () => {
  it('un corte por tiempo: la campana sale una vez y el cron manda el email con la misma clave, una sola vez', async () => {
    const { owner, docId, versionId, link } = await sendSetup('rty-send');
    failFor(owner.email, TIMEOUT);
    const visitId = await visit(link, docId, versionId);
    expect(triedTo(owner.email)).toHaveLength(1);
    expect(await readingNotices(owner.id, visitId)).toBe(1);
    const key = triedTo(owner.email)[0].idempotencyKey;
    expect(key).toMatch(/^send-reading\//);
    mail.fail = null;
    await retryReadingAlerts(new Date(Date.now() + 61_000));
    expect(sentTo(owner.email)).toHaveLength(1);
    expect(sentTo(owner.email)[0].idempotencyKey).toBe(key);
    expect(await readingNotices(owner.id, visitId)).toBe(1);
    await retryReadingAlerts(new Date(Date.now() + 61_000));
    expect(sentTo(owner.email)).toHaveLength(1);
  });

  it('rechazado no se reintenta; con los avisos apagados antes del reintento, tampoco sale', async () => {
    const { owner, docId, versionId, link } = await sendSetup('rty-send-rej');
    failFor(owner.email, REJECTED);
    await visit(link, docId, versionId);
    mail.fail = null;
    await retryReadingAlerts(new Date(Date.now() + 61_000));
    expect(triedTo(owner.email)).toHaveLength(1);
    expect(sentTo(owner.email)).toHaveLength(0);

    const other = await sendSetup('rty-send-off');
    failFor(other.owner.email, PROVIDER);
    await visit(other.link, other.docId, other.versionId);
    await getDb().prepare('UPDATE send_links SET notify = 0 WHERE id = ?').run(other.link.id);
    mail.fail = null;
    await retryReadingAlerts(new Date(Date.now() + 61_000));
    expect(triedTo(other.owner.email)).toHaveLength(1);
    expect(sentTo(other.owner.email)).toHaveLength(0);
  });
});

describe('Send: resumen de avisos (los que pasaron el tope por hora)', () => {
  /** Un link de un compañero, con 4 avisos sin mandar de una hora ya cerrada: el resumen va al dueño y al compañero. */
  async function digestSetup(label: string) {
    const s = await sendSetup(label);
    const mate = await makeUser(`${label}-mate`);
    const team = await ensureWorkspace(s.owner.id);
    await addMember(team.id, mate.id, 'member');
    await getDb().prepare('UPDATE send_links SET created_by = ?, alert_digest = 4, alert_window_at = ? WHERE id = ?').run(mate.id, Date.now() - 2 * 3_600_000, s.link.id);
    return { ...s, mate };
  }
  const digestNotices = async (userId: string, linkId: string) =>
    Number(((await getDb().prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND type = 'send_activity' AND source_id = ?").get(userId, linkId)) as { n: number }).n);

  it('si a uno no le sale, el reintento es solo para esa persona y con la misma clave; la campana sale una vez', async () => {
    const { owner, mate, link } = await digestSetup('dg-retry');
    failFor(owner.email, PROVIDER);
    await flushAlertDigests();
    expect(sentTo(mate.email)).toHaveLength(1);
    expect(triedTo(owner.email)).toHaveLength(1);
    const key = triedTo(owner.email)[0].idempotencyKey;
    expect(key).toMatch(/^send-digest\//);
    mail.fail = null;
    await flushAlertDigests(new Date(Date.now() + 61_000));
    expect(sentTo(owner.email)).toHaveLength(1);
    expect(sentTo(owner.email)[0].idempotencyKey).toBe(key);
    // A quien ya le salió no le llega de nuevo, y la campana no se repite.
    expect(sentTo(mate.email)).toHaveLength(1);
    expect(await digestNotices(owner.id, link.id)).toBe(1);
    expect(await digestNotices(mate.id, link.id)).toBe(1);
    await flushAlertDigests(new Date(Date.now() + 10 * 60_000));
    expect(sentTo(owner.email)).toHaveLength(1);
  });

  it('un corte por tiempo frena la tanda: los que faltan salen el próximo minuto, una vez cada uno', async () => {
    const { owner, mate } = await digestSetup('dg-timeout');
    failFor(owner.email, TIMEOUT);
    await flushAlertDigests();
    expect(triedTo(owner.email)).toHaveLength(1);
    expect(triedTo(mate.email)).toHaveLength(0);
    mail.fail = null;
    await flushAlertDigests(new Date(Date.now() + 61_000));
    expect(sentTo(owner.email)).toHaveLength(1);
    expect(sentTo(mate.email)).toHaveLength(1);
    expect(sentTo(owner.email)[0].idempotencyKey).toBe(triedTo(owner.email)[0].idempotencyKey);
  });

  it('otra corrida a la vez, mientras se manda el reintento, no lo toma ni manda el resumen que espera detrás', async () => {
    const { owner, mate, link } = await digestSetup('dg-lease');
    failFor(owner.email, PROVIDER);
    await flushAlertDigests();
    mail.fail = null;
    await getDb().prepare('UPDATE send_links SET alert_digest = 2, alert_window_at = ? WHERE id = ?').run(Date.now() - 2 * 3_600_000, link.id);
    const at = new Date(Date.now() + 61_000);
    let inner: number | null = null;
    mail.before = async (opts) => {
      if (opts.to === owner.email && inner === null) inner = await flushAlertDigests(at);
    };
    await flushAlertDigests(at);
    mail.before = null;
    // La corrida de adentro no mandó nada; la de afuera mandó el reintento y, después, el resumen nuevo.
    expect(inner).toBe(0);
    expect(sentTo(owner.email)).toHaveLength(2);
    expect(sentTo(mate.email)).toHaveLength(2);
    expect(await digestNotices(owner.id, link.id)).toBe(2);
  });

  it('rechazado no se reintenta; con un reintento pendiente, el resumen nuevo espera y sale después', async () => {
    const rej = await digestSetup('dg-rej');
    failFor(rej.owner.email, REJECTED);
    await flushAlertDigests();
    mail.fail = null;
    await flushAlertDigests(new Date(Date.now() + 61_000));
    expect(triedTo(rej.owner.email)).toHaveLength(1);

    const { owner, mate, link } = await digestSetup('dg-wait');
    failFor(owner.email, PROVIDER);
    await flushAlertDigests();
    // Mientras el email de esa hora sigue pendiente, llegan más avisos de otra hora ya cerrada: esperan.
    await getDb().prepare('UPDATE send_links SET alert_digest = 2, alert_window_at = ? WHERE id = ?').run(Date.now() - 2 * 3_600_000, link.id);
    await flushAlertDigests(new Date(Date.now() + 30_000));
    expect(await digestNotices(mate.id, link.id)).toBe(1);
    mail.fail = null;
    // Sale el pendiente y, resuelto ese, el nuevo (a los dos, con su campana), cada uno con su clave.
    await flushAlertDigests(new Date(Date.now() + 61_000));
    expect(sentTo(owner.email)).toHaveLength(2);
    expect(sentTo(mate.email)).toHaveLength(2);
    expect(new Set(sentTo(owner.email).map((m) => m.idempotencyKey)).size).toBe(2);
    expect(await digestNotices(mate.id, link.id)).toBe(2);
    await flushAlertDigests(new Date(Date.now() + 10 * 61_000));
    expect(sentTo(owner.email)).toHaveLength(2);
  });
});

describe('Send: código de verificación por email', () => {
  it('si el email nuevo no sale, el código anterior sigue sirviendo y el nuevo no; si sale, el anterior deja de servir', async () => {
    const { link } = await sendSetup('rty-code');
    const { session } = await createSession(link);
    const viewer = `rty-viewer-${uid()}@example.test`;
    await submitEmail(link, session, viewer);
    const s = { ...session, email: viewer, email_verified: 0 };
    const code = (i: number) => /\b(\d{6})\b/.exec(mail.sent.filter((m) => m.to === viewer)[i]?.text ?? '')?.[1] ?? '';

    await sendEmailCode(link, s, 'en', `ip-${uid()}`);
    const first = code(0);
    expect(first).toMatch(/^\d{6}$/);
    // El segundo no sale: 502 y el primero sigue andando.
    failFor(viewer, TIMEOUT);
    await expect(sendEmailCode(link, s, 'en', `ip-${uid()}`)).rejects.toMatchObject({ code: 'email_failed', status: 502 });
    const unsent = /\b(\d{6})\b/.exec(triedTo(viewer).at(-1)!.text)![1];
    mail.fail = null;
    if (unsent !== first) await expect(verifyEmailCode(link, s, unsent)).rejects.toMatchObject({ code: 'bad_code' });
    await verifyEmailCode(link, s, first);
    const verified = (await getDb().prepare('SELECT email_verified FROM send_sessions WHERE id = ?').get(session.id)) as { email_verified: number };
    expect(verified.email_verified).toBe(1);
  });

  it('dos pedidos a la vez: el que termina último no invalida el código del que pidió después', async () => {
    const { link } = await sendSetup('rty-code-race');
    const { session } = await createSession(link);
    const viewer = `rty-viewer-${uid()}@example.test`;
    await submitEmail(link, session, viewer);
    const s = { ...session, email: viewer, email_verified: 0 };
    // El primer email se demora hasta que el segundo salió.
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let held = false;
    mail.before = async () => {
      if (held) return;
      held = true;
      await gate;
    };
    const first = sendEmailCode(link, s, 'en', `ip-${uid()}`);
    await vi.waitFor(() => expect(triedTo(viewer)).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 5));
    await sendEmailCode(link, s, 'en', `ip-${uid()}`);
    release();
    await first;
    const [a, b] = triedTo(viewer).map((m) => /\b(\d{6})\b/.exec(m.text)![1]);
    // Vale el último que se pidió (como siempre); el primero ya no.
    if (a !== b) await expect(verifyEmailCode(link, s, a)).rejects.toMatchObject({ code: 'bad_code' });
    await verifyEmailCode(link, s, b);
  });

  it('cuando el nuevo sale, el anterior ya no sirve', async () => {
    const { link } = await sendSetup('rty-code-ok');
    const { session } = await createSession(link);
    const viewer = `rty-viewer-${uid()}@example.test`;
    await submitEmail(link, session, viewer);
    const s = { ...session, email: viewer, email_verified: 0 };
    await sendEmailCode(link, s, 'en', `ip-${uid()}`);
    await sendEmailCode(link, s, 'en', `ip-${uid()}`);
    const [first, second] = sentTo(viewer).map((m) => /\b(\d{6})\b/.exec(m.text)![1]);
    const open = (await getDb().prepare('SELECT COUNT(*) AS n FROM send_email_codes WHERE session_id = ? AND used_at IS NULL').get(session.id)) as { n: number };
    expect(Number(open.n)).toBe(1);
    if (first !== second) await expect(verifyEmailCode(link, s, first)).rejects.toMatchObject({ code: 'bad_code' });
    await verifyEmailCode(link, s, second);
  });
});

// ---------- Sign ----------

async function pdf(pages = 2): Promise<Buffer> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage([612, 792]).drawText(`Page ${i + 1}`, { x: 50, y: 700 });
  return Buffer.from(await doc.save());
}

let owner: SignActor;
beforeAll(async () => {
  const email = `rty-sign-owner-${uid()}@example.test`;
  const o = await upsertUser({ email, name: 'Owner', image: null });
  await ensureWorkspace(o.id);
  owner = { ws: o.id, person: o.id, admin: true, email, name: 'Owner' };
});

/** Sobre con dos firmantes en orden, listo para enviar. */
async function draft() {
  const env = await createEnvelope(owner, { title: `Contract ${uid()}`, otpRequired: false, signingOrder: 'sequential' });
  await setDocument(owner, env.id, { bytes: await pdf(2), name: 'contract.pdf' });
  const a = `rty-a-${uid()}@example.test`;
  const b = `rty-b-${uid()}@example.test`;
  const saved = await saveRecipients(owner, env.id, [
    { role: 'signer', name: 'Signer One', email: a, routingOrder: 1 },
    { role: 'signer', name: 'Signer Two', email: b, routingOrder: 2 },
  ]);
  const r1 = saved.find((r) => r.email === a)!;
  const r2 = saved.find((r) => r.email === b)!;
  await saveFields(owner, env.id, [
    { recipientId: r1.id, kind: 'signature', page: 1, x: 0.1, y: 0.8, w: 0.3, h: 0.06 },
    { recipientId: r2.id, kind: 'signature', page: 2, x: 0.1, y: 0.8, w: 0.3, h: 0.06 },
  ]);
  return { env, a, b, r1, r2 };
}

const recipient = async (envId: string, id: string) => (await listRecipients(envId)).find((r) => r.id === id)!;

describe('Sign: invitaciones y recordatorios', () => {
  it('una invitación que no salió no cuenta como enviada y la reintenta el cron con la misma clave; el segundo sigue esperando su turno', async () => {
    const { env, a, b, r1, r2 } = await draft();
    failFor(a, TIMEOUT);
    await sendEnvelope(owner, env.id);
    expect((await getEnvelopeRow(owner.ws, env.id))!.status).toBe('sent');
    const first = await recipient(env.id, r1.id);
    expect(first.status).toBe('created');
    expect(first.notified_at).toBeNull();
    const key = triedTo(a)[0].idempotencyKey;
    expect(key).toMatch(/^sign\//);
    mail.fail = null;
    await runSignCron(later());
    expect(sentTo(a)).toHaveLength(1);
    expect(sentTo(a)[0].idempotencyKey).toBe(key);
    const after = await recipient(env.id, r1.id);
    expect(after.status).toBe('sent');
    expect(after.notified_at).toBeTruthy();
    // El segundo firmante todavía no recibe nada (orden de firma).
    expect(triedTo(b)).toHaveLength(0);
    expect((await recipient(env.id, r2.id)).status).toBe('created');
    await runSignCron(later());
    expect(sentTo(a)).toHaveLength(1);
  });

  it('una invitación que se cortó antes de anotar el resultado queda marcada y la retoma el cron; la que se está mandando ahora no', async () => {
    const { env, a, r1 } = await draft();
    // El envío se corta (tira) en el medio del pedido: no se llega a anotar nada después.
    mail.before = async () => {
      throw new Error('cut');
    };
    await sendEnvelope(owner, env.id).catch(() => undefined);
    mail.before = null;
    const cut = await recipient(env.id, r1.id);
    expect(cut.notified_at).toBeNull();
    expect(cut.invite_failed_at).toBeTruthy();
    // Recién marcada: el cron todavía no la toca (podría estar saliendo).
    await runSignCron();
    expect(sentTo(a)).toHaveLength(0);
    await runSignCron(later());
    expect(sentTo(a)).toHaveLength(1);
    expect((await recipient(env.id, r1.id)).notified_at).toBeTruthy();
  });

  it('rechazada: no se reintenta en cada corrida; recordar a mano sin ningún email que salga contesta 502', async () => {
    const { env, a, r1 } = await draft();
    failFor(a, REJECTED);
    await sendEnvelope(owner, env.id);
    await runSignCron(later());
    await runSignCron(later());
    // Un intento al enviar y uno del cron: después queda tomado (lo vuelve a intentar el recordatorio, a su ritmo).
    expect(triedTo(a)).toHaveLength(2);
    expect((await recipient(env.id, r1.id)).status).toBe('created');
    // Quien envió se entera en la app de que no salió.
    const notice = (await getDb()
      .prepare("SELECT body FROM notifications WHERE user_id = ? AND type = 'sign_activity' AND source_id = ?")
      .all(owner.person, env.id)) as Array<{ body: string }>;
    expect(notice.some((n) => n.body.includes('Signer One'))).toBe(true);
    await expect(remindEnvelope(owner, env.id)).rejects.toMatchObject({ code: 'email_failed', status: 502 });
    mail.fail = null;
    expect(await remindEnvelope(owner, env.id)).toBe(1);
    expect((await recipient(env.id, r1.id)).status).toBe('sent');
  });

  it('una invitación cortada por tiempo que llegó igual: al abrir el link queda como avisado y el cron no la repite', async () => {
    const { env, a, r1 } = await draft();
    failFor(a, TIMEOUT);
    await sendEnvelope(owner, env.id);
    mail.fail = null;
    const token = /\/sign\/([A-Za-z0-9_-]{43})/.exec(triedTo(a)[0].text)![1];
    const resolved = (await resolveToken(token))!;
    await markViewed(resolved, { ip: '203.0.113.7', ua: 'vitest' });
    const viewed = await recipient(env.id, r1.id);
    expect(viewed.status).toBe('viewed');
    expect(viewed.notified_at).toBeTruthy();
    await runSignCron();
    expect(triedTo(a)).toHaveLength(1);
  });

  it('el link de un destinatario se crea una sola vez aunque se pida dos veces a la vez', async () => {
    const { env, r2 } = await draft();
    const fresh = await recipient(env.id, r2.id);
    expect(fresh.token_nonce).toBeNull();
    const [t1, t2] = await Promise.all([recipientToken(fresh), recipientToken(fresh)]);
    expect(t1).toBe(t2);
  });

  it('un recordatorio del cron que no salió vuelve a quedar pendiente y sale en la próxima corrida', async () => {
    const { env, a, r1 } = await draft();
    await sendEnvelope(owner, env.id);
    expect(sentTo(a)).toHaveLength(1);
    const old = new Date(Date.now() - 3 * 86_400_000).toISOString();
    await getDb().prepare('UPDATE sign_envelopes SET reminder_days = 1 WHERE id = ?').run(env.id);
    await getDb().prepare('UPDATE sign_recipients SET notified_at = ?, reminded_at = ? WHERE id = ?').run(old, old, r1.id);
    failFor(a, PROVIDER);
    await runSignCron();
    expect(triedTo(a)).toHaveLength(2);
    expect((await recipient(env.id, r1.id)).reminded_at).toBe(old);
    const key = triedTo(a)[1].idempotencyKey;
    mail.fail = null;
    await runSignCron();
    expect(sentTo(a)).toHaveLength(2);
    expect(sentTo(a)[1].idempotencyKey).toBe(key);
    await runSignCron();
    expect(sentTo(a)).toHaveLength(2);
  });
});
