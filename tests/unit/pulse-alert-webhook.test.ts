import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { nanoid } from 'nanoid';
import { getDb, upsertUser } from '@/lib/db';
import { parseIngestBody } from '@/lib/analytics/ingest-core';
import { storeEvents } from '@/lib/analytics/ingest';
import { createProject, getProject, type ProjectRow } from '@/lib/analytics/projects';
import { createInsight } from '@/lib/analytics/records';
import { insightQuerySchema } from '@/lib/analytics/types';
import { AlertWebhookUrlError, createAlert, getAlert, runAlertsCron, sendAlertWebhookTest, updateAlert } from '@/lib/analytics/alerts';
import { alertWebhookBody, alertWebhookHint, alertWebhookKind, cleanAlertWebhookUrl, fakeAlertWebhookDeliveries, type AlertWebhookPayload } from '@/lib/analytics/alert-webhook';

const DAY = 86_400_000;
const NOW = Date.now();
const created: string[] = [];
const SLACK = 'https://hooks.slack.com/services/T000/B000/abcdefghijklmnop';
const prevFake = process.env.PULSE_ALERT_WEBHOOK_FAKE;

async function setup() {
  const user = await upsertUser({ email: `pulse-alert-hook-${nanoid(8)}@test.dev` });
  const project = await createProject(user.id, user.id, 'P');
  created.push(project.id);
  const insight = await createInsight(project.id, user.id, { name: 'Signups <prod>', query: insightQuerySchema.parse({ kind: 'trends', series: [{ event: 'signup' }] }) });
  const fresh = (await getProject(project.workspace_id, project.id)) as ProjectRow;
  const parsed = parseIngestBody(
    JSON.stringify({
      api_key: fresh.public_key,
      batch: ['a', 'b', 'c'].map((d) => ({ event: 'signup', distinct_id: d, timestamp: new Date(NOW - DAY).toISOString(), properties: {} })),
    }),
  );
  if (!parsed.ok) throw new Error(parsed.error);
  await storeEvents(fresh, parsed.events, null);
  return { user, project, insight };
}

const base = { seriesIndex: 0, condition: 'above' as const, threshold: 2, frequency: 'daily' as const, enabled: true, subscribers: [], email: false };
const to = (url: string) => fakeAlertWebhookDeliveries().filter((d) => d.url === url);

beforeAll(() => {
  process.env.PULSE_ALERT_WEBHOOK_FAKE = '1';
});
beforeEach(() => {
  fakeAlertWebhookDeliveries().length = 0;
});
afterAll(async () => {
  if (prevFake === undefined) delete process.env.PULSE_ALERT_WEBHOOK_FAKE;
  else process.env.PULSE_ALERT_WEBHOOK_FAKE = prevFake;
  for (const id of created) {
    await getDb().prepare('DELETE FROM analytics_events WHERE project_id = ?').run(id);
    await getDb().prepare('DELETE FROM analytics_alerts WHERE project_id = ?').run(id);
    await getDb().prepare('DELETE FROM analytics_projects WHERE id = ?').run(id);
  }
});

const payload: AlertWebhookPayload = {
  event: 'pulse.alert.fired',
  text: 'Alert "A <b>" fired. 3 on Signups.',
  alert: { id: 'al_1', name: 'A', condition: 'above', threshold: 2, frequency: 'daily' },
  insight: { id: 'in_1', name: 'Signups & co', kind: 'trends', url: 'https://example.com/en/app/pulse/insights/in_1' },
  value: 3,
  previous: 1,
  sentAt: new Date(NOW).toISOString(),
};

describe('Pulse: formato del webhook de alertas', () => {
  it('reconoce Slack y Discord; el resto es JSON genérico', () => {
    expect(alertWebhookKind(SLACK)).toBe('slack');
    expect(alertWebhookKind('https://discord.com/api/webhooks/1/abc')).toBe('discord');
    expect(alertWebhookKind('https://discordapp.com/api/webhooks/1/abc')).toBe('discord');
    expect(alertWebhookKind('https://discord.com/channels/1')).toBe('generic');
    expect(alertWebhookKind('https://example.com/hook')).toBe('generic');
  });

  it('Slack recibe texto escapado con link; Discord, sin menciones; el genérico, todo', () => {
    const slack = alertWebhookBody('slack', payload) as { text: string };
    expect(Object.keys(slack)).toEqual(['text']);
    expect(slack.text).toContain('&lt;b&gt;');
    expect(slack.text).toContain('<https://example.com/en/app/pulse/insights/in_1|Signups &amp; co>');
    const discord = alertWebhookBody('discord', payload) as { content: string; allowed_mentions: { parse: string[] } };
    expect(discord.content).toContain(payload.insight.url);
    expect(discord.allowed_mentions.parse).toEqual([]);
    expect(alertWebhookBody('generic', payload)).toMatchObject({ event: 'pulse.alert.fired', value: 3, previous: 1, insight: { id: 'in_1' } });
  });

  it('la pista no muestra el token', () => {
    const hint = alertWebhookHint(SLACK);
    expect(hint.startsWith('hooks.slack.com/…')).toBe(true);
    expect(hint).not.toContain('abcdefghijkl');
  });

  it('solo acepta https sin credenciales en la URL', async () => {
    expect(await cleanAlertWebhookUrl('http://example.com/x')).toEqual({ error: 'invalid_webhook_url' });
    expect(await cleanAlertWebhookUrl('https://user:pw@example.com/x')).toEqual({ error: 'invalid_webhook_url' });
    expect(await cleanAlertWebhookUrl('nope')).toEqual({ error: 'invalid_webhook_url' });
    expect(await cleanAlertWebhookUrl(`https://example.com/${'a'.repeat(1001)}`)).toEqual({ error: 'invalid_webhook_url' });
    expect(await cleanAlertWebhookUrl(SLACK)).toEqual({ url: SLACK });
  });

  it('fuera del modo fake rechaza hosts privados', async () => {
    process.env.PULSE_ALERT_WEBHOOK_FAKE = '0';
    const prevAllow = process.env.ALLOW_PRIVATE_WEBHOOKS;
    delete process.env.ALLOW_PRIVATE_WEBHOOKS;
    try {
      expect(await cleanAlertWebhookUrl('https://127.0.0.1/hook')).toEqual({ error: 'private_webhook_url' });
      expect(await cleanAlertWebhookUrl('https://169.254.169.254/latest')).toEqual({ error: 'private_webhook_url' });
    } finally {
      process.env.PULSE_ALERT_WEBHOOK_FAKE = '1';
      if (prevAllow !== undefined) process.env.ALLOW_PRIVATE_WEBHOOKS = prevAllow;
    }
  });
});

describe('Pulse: alertas a un webhook', () => {
  it('guarda la URL cifrada y nunca la devuelve entera', async () => {
    const { user, project, insight } = await setup();
    const alert = await createAlert(project.id, user.id, { ...base, name: 'Hook', insightId: insight.id, webhookUrl: SLACK });
    if (typeof alert === 'string') throw new Error(alert);
    expect(alert.webhook).toEqual({ kind: 'slack', hint: alertWebhookHint(SLACK) });
    expect(JSON.stringify(alert)).not.toContain('abcdefghijklmnop');
    const row = (await getDb().prepare('SELECT webhook_url FROM analytics_alerts WHERE id = ?').get(alert.id)) as { webhook_url: string };
    expect(row.webhook_url).not.toContain('hooks.slack.com');
  });

  it('una URL mala no crea la alerta', async () => {
    const { user, project, insight } = await setup();
    expect(await createAlert(project.id, user.id, { ...base, name: 'Bad', insightId: insight.id, webhookUrl: 'http://x.test' })).toBe('invalid_webhook_url');
    const n = (await getDb().prepare('SELECT COUNT(*) AS n FROM analytics_alerts WHERE project_id = ?').get(project.id)) as { n: number };
    expect(Number(n.n)).toBe(0);
  });

  it('al dispararse manda un solo mensaje y no lo repite mientras sigue disparada', async () => {
    const { user, project, insight } = await setup();
    const url = `https://hooks.slack.com/services/T1/B1/${nanoid(16).replace(/[^A-Za-z0-9]/g, 'x')}`;
    const alert = await createAlert(project.id, user.id, { ...base, name: 'Muchos signups', insightId: insight.id, webhookUrl: url });
    if (typeof alert === 'string') throw new Error(alert);
    await runAlertsCron({ now: NOW });
    const sent = to(url);
    expect(sent).toHaveLength(1);
    expect(String(sent[0].body.text)).toContain('Muchos signups');
    expect(String(sent[0].body.text)).toContain(`/app/pulse/insights/${insight.id}`);
    const after = await getAlert(project.id, alert.id);
    expect(after?.webhookError).toBeNull();
    expect(after?.webhookSentAt).toBe(NOW);
    await getDb().prepare('UPDATE analytics_alerts SET next_check_at = 0 WHERE id = ?').run(alert.id);
    await runAlertsCron({ now: NOW + 1000 });
    expect(to(url)).toHaveLength(1);
  });

  it('un webhook que falla no corta el aviso en la app y deja el error a la vista', async () => {
    const { user, project, insight } = await setup();
    const url = `https://example.com/fail/${nanoid(8)}`;
    const alert = await createAlert(project.id, user.id, { ...base, name: 'Falla', insightId: insight.id, webhookUrl: url });
    if (typeof alert === 'string') throw new Error(alert);
    await runAlertsCron({ now: NOW });
    const after = await getAlert(project.id, alert.id);
    expect(after?.state).toBe('firing');
    expect(after?.webhookError).toBe('http_500');
    const notices = await getDb().prepare("SELECT id FROM notifications WHERE user_id = ? AND type = 'analytics_alert' AND source_id = ?").all(user.id, alert.id);
    expect(notices).toHaveLength(1);
  });

  it('la prueba manda un mensaje de prueba; sin webhook avisa que no hay', async () => {
    const { user, project, insight } = await setup();
    const url = `https://example.com/hook/${nanoid(8)}`;
    const alert = await createAlert(project.id, user.id, { ...base, name: 'Prueba', insightId: insight.id });
    if (typeof alert === 'string') throw new Error(alert);
    expect(await sendAlertWebhookTest(project.id, alert.id, NOW)).toBe('no_webhook');
    await updateAlert(project.id, alert.id, { webhookUrl: url });
    expect(await sendAlertWebhookTest(project.id, alert.id, NOW)).toEqual({ ok: true });
    expect(to(url)).toHaveLength(1);
    expect(to(url)[0].body).toMatchObject({ event: 'pulse.alert.test', alert: { id: alert.id }, insight: { id: insight.id } });
    expect(await sendAlertWebhookTest('otro-proyecto', alert.id, NOW)).toBe('not_found');
  });

  it('cambiar o quitar el webhook no toca el resto; una URL mala tira y no cambia nada', async () => {
    const { user, project, insight } = await setup();
    const alert = await createAlert(project.id, user.id, { ...base, name: 'Z', insightId: insight.id, webhookUrl: SLACK });
    if (typeof alert === 'string') throw new Error(alert);
    await getDb().prepare("UPDATE analytics_alerts SET state = 'firing' WHERE id = ?").run(alert.id);
    await expect(updateAlert(project.id, alert.id, { webhookUrl: 'ftp://x' })).rejects.toBeInstanceOf(AlertWebhookUrlError);
    expect((await getAlert(project.id, alert.id))?.webhook?.kind).toBe('slack');
    const discord = await updateAlert(project.id, alert.id, { webhookUrl: 'https://discord.com/api/webhooks/1/tok' });
    expect(discord?.webhook?.kind).toBe('discord');
    expect(discord?.state).toBe('firing');
    // Otro cambio sin el campo conserva el webhook.
    expect((await updateAlert(project.id, alert.id, { email: true }))?.webhook?.kind).toBe('discord');
    expect((await updateAlert(project.id, alert.id, { webhookUrl: null }))?.webhook).toBeNull();
  });
});
