import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { nanoid } from 'nanoid';
import { getDb, upsertUser } from '@/lib/db';
import { parseIngestBody } from '@/lib/analytics/ingest-core';
import { storeEvents } from '@/lib/analytics/ingest';
import { createProject, getProject, type ProjectRow } from '@/lib/analytics/projects';
import { createInsight } from '@/lib/analytics/records';
import { insightQuerySchema } from '@/lib/analytics/types';
import { ALERT_CHECKS_KEPT, createAlert, deleteAlert, listAlertChecks, runAlertsCron } from '@/lib/analytics/alerts';

/** Historial de alertas de Pulse: cada chequeo del cron queda con su resultado y a quién avisó. */
const DAY = 86_400_000;
const NOW = Date.now();
const created: string[] = [];
const prevFake = process.env.PULSE_ALERT_WEBHOOK_FAKE;

async function setup() {
  const user = await upsertUser({ email: `pulse-alert-history-${nanoid(8)}@test.dev` });
  const project = await createProject(user.id, user.id, 'P');
  created.push(project.id);
  const insight = await createInsight(project.id, user.id, { name: 'Signups', query: insightQuerySchema.parse({ kind: 'trends', series: [{ event: 'signup' }] }) });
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
const due = (id: string) => getDb().prepare('UPDATE analytics_alerts SET next_check_at = 0 WHERE id = ?').run(id);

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

describe('Pulse: historial de alertas', () => {
  it('guarda disparó, sigue disparada y ok, el más nuevo primero, con a quién avisó', async () => {
    const { user, project, insight } = await setup();
    const alert = await createAlert(project.id, user.id, { ...base, name: 'Signups', insightId: insight.id, webhookUrl: `https://hooks.slack.com/services/T1/B1/${nanoid(16).replace(/[^A-Za-z0-9]/g, 'x')}` });
    if (typeof alert === 'string') throw new Error(alert);
    expect(await listAlertChecks(project.id, alert.id)).toEqual([]);

    await runAlertsCron({ now: NOW });
    await due(alert.id);
    await runAlertsCron({ now: NOW + 1000 });
    await getDb().prepare('UPDATE analytics_alerts SET threshold = 100, next_check_at = 0 WHERE id = ?').run(alert.id);
    await runAlertsCron({ now: NOW + 2000 });

    const checks = await listAlertChecks(project.id, alert.id);
    expect(checks.map((c) => c.outcome)).toEqual(['ok', 'firing', 'fired']);
    expect(checks.map((c) => c.checkedAt)).toEqual([NOW + 2000, NOW + 1000, NOW]);
    expect(checks[2]).toMatchObject({ value: 3, notified: 1, emailed: 0, webhook: 'ok' });
    // Mientras sigue disparada no vuelve a avisar.
    expect(checks[1]).toMatchObject({ value: 3, notified: 0, emailed: 0, webhook: null });
    expect(checks[0]).toMatchObject({ value: 3, notified: 0, webhook: null });
  });

  it('un webhook que falla queda con su código en el chequeo', async () => {
    const { user, project, insight } = await setup();
    const alert = await createAlert(project.id, user.id, { ...base, name: 'Falla', insightId: insight.id, webhookUrl: `https://example.com/fail/${nanoid(8)}` });
    if (typeof alert === 'string') throw new Error(alert);
    await runAlertsCron({ now: NOW });
    const [check] = await listAlertChecks(project.id, alert.id);
    expect(check).toMatchObject({ outcome: 'fired', notified: 1, webhook: 'http_500' });
  });

  it(`guarda solo los últimos ${ALERT_CHECKS_KEPT} chequeos por alerta`, async () => {
    const { user, project, insight } = await setup();
    const alert = await createAlert(project.id, user.id, { ...base, name: 'Muchos', insightId: insight.id, threshold: 100 });
    if (typeof alert === 'string') throw new Error(alert);
    for (let i = 0; i < ALERT_CHECKS_KEPT + 5; i++) {
      await getDb()
        .prepare("INSERT INTO analytics_alert_checks (id, alert_id, checked_at, outcome, notified, emailed) VALUES (?, ?, ?, 'ok', 0, 0)")
        .run(`ac_t${nanoid(10)}`, alert.id, NOW - DAY - i * 1000);
    }
    await runAlertsCron({ now: NOW });
    const checks = await listAlertChecks(project.id, alert.id);
    expect(checks).toHaveLength(ALERT_CHECKS_KEPT);
    expect(checks[0]).toMatchObject({ checkedAt: NOW, outcome: 'ok', value: 3 });
    const n = (await getDb().prepare('SELECT COUNT(*) AS n FROM analytics_alert_checks WHERE alert_id = ?').get(alert.id)) as { n: number };
    expect(Number(n.n)).toBe(ALERT_CHECKS_KEPT);
    expect(checks[ALERT_CHECKS_KEPT - 1].checkedAt).toBe(NOW - DAY - (ALERT_CHECKS_KEPT - 2) * 1000);
  });

  it('otro proyecto no ve el historial y borrar la alerta lo borra', async () => {
    const a = await setup();
    const b = await setup();
    const alert = await createAlert(a.project.id, a.user.id, { ...base, name: 'Mía', insightId: a.insight.id });
    if (typeof alert === 'string') throw new Error(alert);
    await runAlertsCron({ now: NOW });
    expect(await listAlertChecks(a.project.id, alert.id)).toHaveLength(1);
    expect(await listAlertChecks(b.project.id, alert.id)).toEqual([]);
    expect(await deleteAlert(a.project.id, alert.id)).toBe(true);
    const n = (await getDb().prepare('SELECT COUNT(*) AS n FROM analytics_alert_checks WHERE alert_id = ?').get(alert.id)) as { n: number };
    expect(Number(n.n)).toBe(0);
  });
});
