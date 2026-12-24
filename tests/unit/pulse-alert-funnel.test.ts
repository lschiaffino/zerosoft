import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { nanoid } from 'nanoid';
import { getDb, upsertUser } from '@/lib/db';
import { parseIngestBody } from '@/lib/analytics/ingest-core';
import { storeEvents } from '@/lib/analytics/ingest';
import { createProject, getProject, type ProjectRow } from '@/lib/analytics/projects';
import { createInsight } from '@/lib/analytics/records';
import { insightQuerySchema } from '@/lib/analytics/types';
import { alertValueText, createAlert, funnelConversionPct, getAlert, listAlertChecks, runAlertsCron } from '@/lib/analytics/alerts';
import { fakeAlertWebhookDeliveries } from '@/lib/analytics/alert-webhook';

/** Alertas sobre embudos: se vigila la conversión total en % sobre el rango del insight. */
const HOUR = 3_600_000;
const NOW = Date.now();
const created: string[] = [];
const prevFake = process.env.PULSE_ALERT_WEBHOOK_FAKE;

/** 4 personas entran al embudo hace 2 horas y 1 compra: 25 %. */
async function setup() {
  const user = await upsertUser({ email: `pulse-alert-funnel-${nanoid(8)}@test.dev` });
  const project = await createProject(user.id, user.id, 'P');
  created.push(project.id);
  const funnel = await createInsight(project.id, user.id, {
    name: 'Checkout',
    query: insightQuerySchema.parse({ kind: 'funnel', steps: [{ event: 'cart' }, { event: 'paid' }], dateRange: { from: '-7d' } }),
  });
  const fresh = (await getProject(project.workspace_id, project.id)) as ProjectRow;
  const at = (ms: number) => new Date(NOW - ms).toISOString();
  const events = [
    ...['a', 'b', 'c', 'd'].map((d) => ({ event: 'cart', distinct_id: d, timestamp: at(2 * HOUR), properties: {} })),
    { event: 'paid', distinct_id: 'a', timestamp: at(HOUR), properties: {} },
  ];
  const parsed = parseIngestBody(JSON.stringify({ api_key: fresh.public_key, batch: events }));
  if (!parsed.ok) throw new Error(parsed.error);
  await storeEvents(fresh, parsed.events, null);
  return { user, project, funnel };
}

const base = { seriesIndex: 3, threshold: 50, frequency: 'daily' as const, enabled: true, subscribers: [], email: false };

beforeAll(() => {
  process.env.PULSE_ALERT_WEBHOOK_FAKE = '1';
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

describe('Pulse: alertas sobre embudos', () => {
  it('funnelConversionPct: del primer al último paso, con dos decimales', () => {
    expect(funnelConversionPct([4, 2, 1])).toBe(25);
    expect(funnelConversionPct([3, 1])).toBe(33.33);
    expect(funnelConversionPct([0, 0])).toBeNull();
    expect(funnelConversionPct([5])).toBeNull();
    expect(alertValueText('funnel', 12.5)).toBe('12.5%');
    expect(alertValueText('trends', 12.5)).toBe('12.5');
  });

  it('se crea sobre un embudo, sin serie, y el DTO dice que es de embudo', async () => {
    const { user, project, funnel } = await setup();
    const alert = await createAlert(project.id, user.id, { ...base, name: 'Checkout', insightId: funnel.id, condition: 'below' });
    if (typeof alert === 'string') throw new Error(alert);
    expect(alert).toMatchObject({ insightKind: 'funnel', seriesIndex: 0 });
  });

  it('dispara cuando la conversión cae debajo del umbral y avisa con %', async () => {
    const { user, project, funnel } = await setup();
    const url = `https://hooks.slack.com/services/T1/B1/${nanoid(16).replace(/[^A-Za-z0-9]/g, 'x')}`;
    const alert = await createAlert(project.id, user.id, { ...base, name: 'Checkout bajo', insightId: funnel.id, condition: 'below', webhookUrl: url });
    if (typeof alert === 'string') throw new Error(alert);
    await runAlertsCron({ now: NOW });
    const [check] = await listAlertChecks(project.id, alert.id);
    // Hace un día todavía no había entrado nadie: no hay valor anterior.
    expect(check).toMatchObject({ outcome: 'fired', value: 25, previous: null, notified: 1, webhook: 'ok' });
    expect((await getAlert(project.id, alert.id))?.state).toBe('firing');
    const sent = fakeAlertWebhookDeliveries().filter((d) => d.url === url);
    expect(String(sent[0].body.text)).toContain('25%');
    const note = (await getDb()
      .prepare("SELECT body FROM notifications WHERE source_type = 'analytics_alert' AND source_id = ? LIMIT 1")
      .get(alert.id)) as { body: string } | undefined;
    expect(note?.body).toContain('25%');
  });

  it('no dispara si la conversión está por encima', async () => {
    const { user, project, funnel } = await setup();
    const alert = await createAlert(project.id, user.id, { ...base, name: 'Checkout ok', insightId: funnel.id, condition: 'below', threshold: 20 });
    if (typeof alert === 'string') throw new Error(alert);
    await runAlertsCron({ now: NOW });
    const [check] = await listAlertChecks(project.id, alert.id);
    expect(check).toMatchObject({ outcome: 'ok', value: 25, notified: 0 });
  });

  it('sigue rechazando insights que no son de tendencias ni de embudo', async () => {
    const { user, project } = await setup();
    const retention = await createInsight(project.id, user.id, { name: 'R', query: insightQuerySchema.parse({ kind: 'retention' }) });
    expect(await createAlert(project.id, user.id, { ...base, name: 'R', insightId: retention.id, condition: 'above' })).toBe('insight_not_found');
  });
});
