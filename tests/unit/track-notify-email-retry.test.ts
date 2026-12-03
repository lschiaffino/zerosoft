/**
 * Emails de avisos de Track (inmediatos y resumen diario) cuando Resend falla: si se puede reintentar (se cortó por
 * tiempo, Resend caído o con límite), el aviso vuelve a quedar pendiente y sale en el próximo intento, con la misma
 * clave si el contenido no cambió; si Resend lo rechazó, no se reintenta para siempre. Con Resend sin contestar, el
 * resto espera al próximo tick en vez de esperar el corte de cada uno.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createIssue, createProject } from '@/lib/track-data';
import { createNotification } from '@/lib/notifications';
import { addMember } from '@/lib/teams';
import type { SendEmailResult } from '@/lib/email';
import { workspaceWithMember } from './access-helpers';
import { makeUser } from './helpers';

type Sent = { to: string; subject: string; text: string; idempotencyKey?: string };
const mail = vi.hoisted(() => ({ sent: [] as Sent[], tried: [] as Sent[], result: null as SendEmailResult | null }));
vi.mock('@/lib/email', async (orig) => ({
  ...(await orig<typeof import('@/lib/email')>()),
  sendEmail: async (opts: Sent): Promise<SendEmailResult> => {
    mail.tried.push(opts);
    if (mail.result) return mail.result;
    mail.sent.push(opts);
    return { ok: true, provider: 'resend' };
  },
}));

const { sendImmediateTrackEmails, sendTrackDigests, setNotifyPrefs } = await import('@/lib/track-notify');

const TIMEOUT: SendEmailResult = { ok: false, provider: 'resend', error: 'resend_timeout', code: 'timeout', retryable: true };
const REJECTED: SendEmailResult = { ok: false, provider: 'resend', error: 'invalid to', status: 422, code: 'rejected', retryable: false };

beforeEach(() => {
  mail.sent = [];
  mail.tried = [];
  mail.result = null;
});

/** Un workspace con un issue y `n` personas que reciben un aviso de ese issue. */
async function setup(label: string, n: number) {
  const w = await workspaceWithMember(label);
  const team = await createProject(w.owner.id, w.team.id, { name: `Team ${label}` });
  const issue = await createIssue(team.id, w.owner.id, { title: `Issue ${label}`, priority: 'low', description: [] });
  const people = [w.member];
  for (let i = 1; i < n; i++) {
    const p = await makeUser(`${label}-p${i}`);
    await addMember(w.team.id, p.id, 'member');
    people.push(p);
  }
  for (const p of people) {
    await createNotification({ userId: p.id, type: 'assigned', title: `Assigned ${label}`, body: 'x', href: `/app/track/issues/${issue.id}`, sourceType: 'track_issue', sourceId: issue.id, meta: { issueIdentifier: label, actorName: 'A' } });
  }
  return { w, people };
}

describe('Track: emails de avisos cuando Resend falla', () => {
  it('inmediato: un corte por tiempo deja el aviso pendiente y el próximo minuto sale, con la misma clave', async () => {
    const { people } = await setup('ntf-retry', 1);
    const [p] = people;
    await setNotifyPrefs(p.id, { emailMode: 'immediate', locale: 'en' }, new Date(Date.now() - 10 * 60_000));
    const t1 = new Date(Date.now() + 2 * 60_000);
    mail.result = TIMEOUT;
    expect(await sendImmediateTrackEmails({ now: t1 })).toBe(0);
    expect(mail.tried).toHaveLength(1);
    const key = mail.tried[0].idempotencyKey;
    expect(key).toMatch(/^track-notify\//);
    mail.result = null;
    expect(await sendImmediateTrackEmails({ now: new Date(t1.getTime() + 60_000) })).toBe(1);
    expect(mail.sent.map((m) => m.to)).toEqual([p.email]);
    // El mismo aviso, el mismo contenido: la misma clave (si el primero salió igual, Resend no lo repite).
    expect(mail.sent[0].idempotencyKey).toBe(key);
    // Y no sale otra vez.
    expect(await sendImmediateTrackEmails({ now: new Date(t1.getTime() + 2 * 60_000) })).toBe(0);
  });

  it('inmediato: lo que Resend rechaza no se reintenta; con Resend sin contestar, los demás esperan al próximo minuto', async () => {
    const { people } = await setup('ntf-reject', 3);
    for (const p of people) await setNotifyPrefs(p.id, { emailMode: 'immediate', locale: 'en' }, new Date(Date.now() - 10 * 60_000));
    const t1 = new Date(Date.now() + 2 * 60_000);
    // Sin contestar: se intenta con uno solo y se corta la vuelta.
    mail.result = TIMEOUT;
    await sendImmediateTrackEmails({ now: t1 });
    expect(mail.tried).toHaveLength(1);
    // Rechazado: cada uno se intenta una vez y no vuelve.
    mail.tried = [];
    mail.result = REJECTED;
    await sendImmediateTrackEmails({ now: new Date(t1.getTime() + 60_000) });
    expect(mail.tried).toHaveLength(3);
    mail.tried = [];
    mail.result = null;
    expect(await sendImmediateTrackEmails({ now: new Date(t1.getTime() + 2 * 60_000) })).toBe(0);
    expect(mail.tried).toHaveLength(0);
  });

  it('inmediato: con el límite de Resend (429) la tanda se corta sin esperar y todos salen el próximo minuto', async () => {
    const { people } = await setup('ntf-429', 3);
    for (const p of people) await setNotifyPrefs(p.id, { emailMode: 'immediate', locale: 'en' }, new Date(Date.now() - 10 * 60_000));
    const t1 = new Date(Date.now() + 2 * 60_000);
    mail.result = { ok: false, provider: 'resend', status: 429, code: 'rate_limited', retryable: true, retryAfter: 3 };
    const started = Date.now();
    await sendImmediateTrackEmails({ now: t1 });
    // No duerme lo que pide Resend: el cron no se queda esperando.
    expect(Date.now() - started).toBeLessThan(2_000);
    // Uno lo intentó y frenó la tanda; ninguno quedó tomado.
    expect(mail.tried).toHaveLength(1);
    mail.result = null;
    expect(await sendImmediateTrackEmails({ now: new Date(t1.getTime() + 60_000) })).toBe(3);
  });

  it('resumen: si falla y se puede reintentar, sale en el próximo tick de la mañana', async () => {
    const { people } = await setup('ntf-digest', 1);
    const [p] = people;
    await setNotifyPrefs(p.id, { emailMode: 'digest', timezone: 'UTC', locale: 'en' }, new Date(Date.now() - 10 * 60_000));
    const at = new Date();
    at.setUTCHours(9, 0, 0, 0);
    if (at.getTime() < Date.now()) at.setUTCDate(at.getUTCDate() + 1);
    mail.result = TIMEOUT;
    expect(await sendTrackDigests({ now: at })).toBe(0);
    mail.result = null;
    expect(await sendTrackDigests({ now: new Date(at.getTime() + 3_600_000) })).toBe(1);
    expect(mail.sent.map((m) => m.to)).toEqual([p.email]);
    expect(mail.sent[0].idempotencyKey).toMatch(/^track-digest\//);
    // Ya salió hoy.
    expect(await sendTrackDigests({ now: new Date(at.getTime() + 2 * 3_600_000) })).toBe(0);
  });
});
