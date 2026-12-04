/**
 * zod 4 runs a field's .default()/.catch() when the key is missing, even inside .partial() or
 * .optional(). Each PATCH below must leave out what the request didn't send, or saving one field
 * resets the others. One block per route that parses a partial body.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { nanoid } from 'nanoid';
import { getDb, upsertUser } from '@/lib/db';
import { productPatchSchema, collectionPatchSchema } from '@/lib/shop-schema';
import { questionPatchSchema, dashboardPatchSchema } from '@/lib/bi/store';
import { actionPatchSchema, alertPatchSchema, dashboardTileSchema, insightQuerySchema } from '@/lib/analytics/types';
import { templatePatchSchema } from '@/lib/hiring/comms';
import { scoreDefPatchSchema, scoreDefSchema } from '@/lib/crm-scoring-schema';
import { createProject } from '@/lib/analytics/projects';
import { createInsight } from '@/lib/analytics/records';
import { createAlert, getAlert, updateAlert } from '@/lib/analytics/alerts';

const keys = (o: object) => Object.keys(o).sort();

describe('PATCH bodies keep unsent fields out (zod 4)', () => {
  it('Shop: PATCH /api/shop/products/[id]', () => {
    expect(productPatchSchema.parse({ title: 'New' })).toStrictEqual({ title: 'New' });
    expect(keys(productPatchSchema.parse({}))).toEqual([]);
  });

  it('Shop: PATCH /api/shop/collections/[id]', () => {
    expect(collectionPatchSchema.parse({ featured: true })).toStrictEqual({ featured: true });
    expect(keys(collectionPatchSchema.parse({ title: 'Sale' }))).toEqual(['title']);
  });

  it('BI: PATCH /api/bi/questions/[id]', () => {
    expect(questionPatchSchema.parse({ name: 'Renamed' })).toStrictEqual({ name: 'Renamed' });
  });

  it('BI: PATCH /api/bi/dashboards/[id]', () => {
    expect(dashboardPatchSchema.parse({ name: 'Board' })).toStrictEqual({ name: 'Board' });
    expect(keys(dashboardPatchSchema.parse({ cards: [] }))).toEqual(['cards']);
  });

  it('Analytics: PATCH /api/analytics/actions/[id]', () => {
    expect(actionPatchSchema.parse({ name: 'Signed up' })).toStrictEqual({ name: 'Signed up' });
  });

  it('Analytics: PATCH /api/analytics/alerts/[id]', () => {
    expect(alertPatchSchema.parse({ email: true })).toStrictEqual({ email: true });
    expect(alertPatchSchema.safeParse({ insightId: 'x', name: 'a' }).data).toStrictEqual({ name: 'a' });
  });

  it('Analytics: dashboard tile settings (filters stay unset when not sent)', () => {
    expect(keys(dashboardTileSchema.parse({ size: 'l' }))).toEqual(['size']);
    expect(dashboardTileSchema.parse({ filters: [] })).toStrictEqual({ filters: [] });
  });

  it('Hiring: PATCH /api/hiring/templates/[id]', () => {
    expect(templatePatchSchema.parse({ name: 'Offer' })).toStrictEqual({ name: 'Offer' });
    expect(keys(templatePatchSchema.parse({ kind: 'offer', subject: 'Hi' }))).toEqual(['subject']);
  });

  it('CRM: PATCH /api/crm/scoring/scores/[id] and score thresholds', () => {
    expect(scoreDefPatchSchema.parse({ name: 'Fit' })).toStrictEqual({ name: 'Fit' });
    expect(keys(scoreDefSchema.parse({ name: 'Fit' }))).toEqual(['name']);
  });
});

describe('Analytics alert: a one-field PATCH changes only that field', () => {
  const projects: string[] = [];
  afterAll(async () => {
    for (const id of projects) {
      await getDb().prepare('DELETE FROM analytics_alerts WHERE project_id = ?').run(id);
      await getDb().prepare('DELETE FROM analytics_projects WHERE id = ?').run(id);
    }
  });

  it('turning email on keeps frequency, subscribers and the rest', async () => {
    const user = await upsertUser({ email: `zod4-patch-${nanoid(8)}@test.dev` });
    const project = await createProject(user.id, user.id, 'P');
    projects.push(project.id);
    const insight = await createInsight(project.id, user.id, { name: 'Signups', query: insightQuerySchema.parse({ kind: 'trends', series: [{ event: 'signup' }] }) });
    const alert = await createAlert(project.id, user.id, {
      name: 'Many', insightId: insight.id, seriesIndex: 0, condition: 'above', threshold: 5, frequency: 'hourly', enabled: false, subscribers: [user.id], email: false,
    });
    if (typeof alert === 'string') throw new Error(alert);
    await updateAlert(project.id, alert.id, alertPatchSchema.parse({ email: true }));
    const after = await getAlert(project.id, alert.id);
    expect(after).toMatchObject({ email: true, frequency: 'hourly', enabled: false, subscribers: [user.id], threshold: 5, name: 'Many' });
  });
});
