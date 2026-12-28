import { afterAll, describe, expect, it } from 'vitest';
import { nanoid } from 'nanoid';
import { getDb, upsertUser } from '@/lib/db';
import { parseIngestBody } from '@/lib/analytics/ingest-core';
import { storeEvents } from '@/lib/analytics/ingest';
import { createProject, getProject, type ProjectRow } from '@/lib/analytics/projects';
import { liveEvents } from '@/lib/analytics/query';
import { MAX_EVENTS_FILTERS, parseEventsFilters, type LiveEvent } from '@/lib/analytics/types';
import { activeFilterCount, activityUrl, EMPTY_ACTIVITY, eventJson, localInputToMs } from '@/lib/analytics/events-explorer';

/** Pulse › Actividad: filtros de propiedades, rango de fechas y JSON del evento. */
const NOW = Date.now();
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const created: string[] = [];

async function setup(): Promise<ProjectRow> {
  const user = await upsertUser({ email: `pulse-activity-${nanoid(8)}@test.dev` });
  const project = await createProject(user.id, user.id, 'P');
  created.push(project.id);
  const fresh = (await getProject(project.workspace_id, project.id)) as ProjectRow;
  const parsed = parseIngestBody(
    JSON.stringify({
      api_key: fresh.public_key,
      batch: [
        { event: 'upgrade', distinct_id: 'ana', timestamp: new Date(NOW - 3 * DAY).toISOString(), properties: { plan: 'pro-monthly', $set: { company: 'Acme' } } },
        { event: 'upgrade', distinct_id: 'bob', timestamp: new Date(NOW - HOUR).toISOString(), properties: { plan: 'team-yearly', seats: 12 } },
        { event: 'viewed_pricing', distinct_id: 'ana', timestamp: new Date(NOW - HOUR).toISOString(), properties: { plan: 'pro-yearly' } },
      ],
    }),
  );
  if (!parsed.ok) throw new Error(parsed.error);
  await storeEvents(fresh, parsed.events, null);
  return fresh;
}

afterAll(async () => {
  for (const id of created) {
    await getDb().prepare('DELETE FROM analytics_events WHERE project_id = ?').run(id);
    await getDb().prepare('DELETE FROM analytics_projects WHERE id = ?').run(id);
  }
});

describe('Pulse: liveEvents con filtros', () => {
  it('filtra por propiedad del evento, de la persona y por rango de fechas', async () => {
    const p = await setup();
    const names = (rows: LiveEvent[]) => rows.map((r) => `${r.event}:${r.distinctId}`);
    expect(await liveEvents(p)).toHaveLength(3);
    expect(names(await liveEvents(p, { filters: [{ key: 'plan', op: 'starts_with', value: 'pro', type: 'event' }] }))).toEqual(['viewed_pricing:ana', 'upgrade:ana']);
    expect(names(await liveEvents(p, { filters: [{ key: 'seats', op: 'gte', value: 10, type: 'event' }] }))).toEqual(['upgrade:bob']);
    expect(names(await liveEvents(p, { filters: [{ key: 'company', op: 'eq', value: 'acme', type: 'person' }] }))).toEqual(['viewed_pricing:ana', 'upgrade:ana']);
    expect(names(await liveEvents(p, { until: NOW - 2 * DAY }))).toEqual(['upgrade:ana']);
    expect(names(await liveEvents(p, { since: NOW - 2 * DAY, event: 'upgrade' }))).toEqual(['upgrade:bob']);
    expect(await liveEvents(p, { since: NOW, until: NOW - DAY })).toEqual([]);
  });
});

describe('Pulse: parseEventsFilters', () => {
  it('sin parámetro da [], JSON válido da los filtros y lo inválido da null', () => {
    expect(parseEventsFilters(null)).toEqual([]);
    expect(parseEventsFilters('[{"key":"plan","op":"contains","value":"pro"}]')).toEqual([{ key: 'plan', op: 'contains', value: 'pro', type: 'event' }]);
    expect(parseEventsFilters('{nope')).toBeNull();
    expect(parseEventsFilters('[{"key":"a\\"b"}]')).toBeNull();
    expect(parseEventsFilters(JSON.stringify(Array.from({ length: MAX_EVENTS_FILTERS + 1 }, () => ({ key: 'a' }))))).toBeNull();
  });
});

describe('Pulse: piezas de la pestaña Actividad', () => {
  it('arma la URL con evento, filtros, rango y cursor', () => {
    const url = new URL(
      activityUrl('ap_1', { event: 'upgrade', filters: [{ key: 'plan', op: 'eq', value: 'pro', type: 'event' }], since: 10, until: 20 }, { after: '5' }),
      'http://x',
    );
    expect(url.pathname).toBe('/api/analytics/events');
    expect(Object.fromEntries(url.searchParams)).toEqual({ project: 'ap_1', after: '5', event: 'upgrade', filters: '[{"key":"plan","op":"eq","value":"pro","type":"event"}]', since: '10', until: '20' });
    expect(new URL(activityUrl('ap_1', { ...EMPTY_ACTIVITY, event: '*' }), 'http://x').searchParams.has('event')).toBe(false);
  });

  it('cuenta los filtros aplicados y lee el datetime-local', () => {
    expect(activeFilterCount(EMPTY_ACTIVITY)).toBe(0);
    expect(activeFilterCount({ event: 'x', filters: [{ key: 'a', op: 'is_set', type: 'event' }], since: 1, until: null })).toBe(2);
    expect(localInputToMs('')).toBeNull();
    expect(localInputToMs('no')).toBeNull();
    expect(localInputToMs('2026-12-15T10:30')).toBe(new Date(2026, 11, 15, 10, 30).getTime());
  });

  it('el JSON del evento lleva las columnas propias como propiedades', () => {
    const e: LiveEvent = { id: 7, event: 'upgrade', distinctId: 'ana', ts: Date.UTC(2026, 11, 15), url: 'https://a.test/x', pathname: '/x', browser: 'Chrome', os: null, device: null, country: 'AR', properties: { plan: 'pro' } };
    expect(JSON.parse(eventJson(e))).toEqual({
      id: 7,
      event: 'upgrade',
      distinct_id: 'ana',
      timestamp: '2026-12-15T00:00:00.000Z',
      properties: { $current_url: 'https://a.test/x', $pathname: '/x', $browser: 'Chrome', $geoip_country_code: 'AR', plan: 'pro' },
    });
  });
});
