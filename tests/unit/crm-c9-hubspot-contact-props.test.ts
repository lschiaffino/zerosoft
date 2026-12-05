/**
 * CRM C9: el sync de dos vías con HubSpot también lleva el celular, la
 * dirección, la provincia o estado, el código postal y la zona horaria del
 * contacto (de fábrica en los dos lados). La entrada los trae (la zona de
 * HubSpot, "america_slash_new_york", con su nombre IANA), la salida los manda
 * cuando cambian acá (la zona como la opción de HubSpot) y lo mandado vuelve
 * igual, sin diferencias ni conflictos. Contra el portal falso
 * (lib/hubspot/fake-portal.ts). Datos inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { updateContact } from '@/lib/crm';
import { addMember, createTeam } from '@/lib/teams';
import { resetFakeHubspotPortal, seedSyncPortal, type FakeHubspotPortal } from '@/lib/hubspot/fake-portal';
import { connectSync } from '@/lib/crm-hubspot-sync/connection';
import { getInbound, runInboundStep, startInbound } from '@/lib/crm-hubspot-sync/inbound';
import { previewOutbound, runOutboundStep, setOutboundMode } from '@/lib/crm-hubspot-sync/outbound';
import { emptyPlan, mapRecord } from '@/lib/crm-hubspot-sync/inbound-map';
import { toHubspot, type OutboundCtx } from '@/lib/crm-hubspot-sync/outbound-map';
import { makeUser } from './helpers';

const KEY = 'pat-na1-c9-contact-props';
let portal: FakeHubspotPortal;

beforeEach(() => {
  vi.stubEnv('CRM_IMPORT_FAKE', '1');
  portal = resetFakeHubspotPortal('crm', seedSyncPortal);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const db = () => getDb();
const one = <T>(q: string, ...a: Array<string | number | null>) => db().prepare(q).get(...a) as Promise<T | undefined>;

async function inboundPass(ws: string) {
  await db().prepare('UPDATE crm_hubspot_inbound SET next_run_at = NULL, locked_until = NULL WHERE user_id = ?').run(ws);
  for (let i = 0; i < 100; i++) {
    const r = await runInboundStep(ws, { budgetMs: 30_000 });
    if (r === 'idle') return;
    expect(r).toBe('progress');
  }
  throw new Error('inbound pass did not finish');
}

async function outboundPass(ws: string) {
  await db().prepare('UPDATE crm_hubspot_outbound SET next_run_at = NULL, locked_until = NULL WHERE user_id = ?').run(ws);
  for (let i = 0; i < 20; i++) {
    const r = await runOutboundStep(ws, { budgetMs: 30_000 });
    if (r !== 'progress') return r;
  }
  throw new Error('outbound pass did not finish');
}

async function live(label: string) {
  const w = await makeUser(label);
  const mate = await makeUser(`${label}-mate`);
  const team = await createTeam(w.id, 'Sales');
  await addMember(team.id, mate.id, 'member');
  portal.owners.get('81')!.email = w.email;
  portal.owners.get('82')!.email = mate.email;
  expect((await connectSync(w.id, w.id, KEY)).ok).toBe(true);
  expect((await startInbound(w.id, w.id)).ok).toBe(true);
  await inboundPass(w.id);
  expect((await getInbound(w.id)).state).toBe('live');
  return w;
}

const contactOf = async (ws: string, hubspotId: string) => {
  const link = await one<{ record_id: string; shadow: string }>("SELECT record_id, shadow FROM crm_hubspot_links WHERE user_id = ? AND object = 'contact' AND hubspot_id = ?", ws, hubspotId);
  const row = await one<Record<string, string>>('SELECT mobile_phone, street_address, state, postal_code, time_zone FROM crm_contacts WHERE id = ?', link!.record_id);
  return { id: link!.record_id, shadow: JSON.parse(link!.shadow) as Record<string, string>, row: row! };
};

describe('HubSpot ↔ contactos: celular, dirección, provincia, código postal y zona horaria', () => {
  it('mapeo puro: entra con la zona IANA; una zona desconocida no toca la nuestra; sale como la opción de HubSpot', () => {
    const m = mapRecord('contacts', { mobilephone: '+1 212 555 0101', address: '742 Evergreen Terrace', state: 'Oregon', zip: '97475', hs_timezone: 'america_slash_new_york' }, emptyPlan());
    expect(m.values).toMatchObject({ mobile_phone: '+1 212 555 0101', street_address: '742 Evergreen Terrace', state: 'Oregon', postal_code: '97475', time_zone: 'America/New_York' });
    expect(m.skip.has('time_zone')).toBe(false);
    expect(mapRecord('contacts', { hs_timezone: 'mars_slash_base' }, emptyPlan()).skip.has('time_zone')).toBe(true);

    const ctx = {
      owners: new Map(),
      stages: new Map(),
      fields: [],
      defs: {
        hs_timezone: { type: 'enumeration', readOnly: false, options: [{ value: 'america_slash_new_york', label: 'New York' }] },
        state: { type: 'string', readOnly: false },
      },
    } as unknown as OutboundCtx;
    expect(toHubspot('contacts', 'time_zone', 'America/New_York', ctx)).toEqual({ ok: true, props: { hs_timezone: 'america_slash_new_york' } });
    expect(toHubspot('contacts', 'time_zone', '', ctx)).toEqual({ ok: true, props: { hs_timezone: '' } });
    expect(toHubspot('contacts', 'time_zone', 'Asia/Tokyo', ctx)).toEqual({ ok: false, code: 'value_not_accepted' });
    expect(toHubspot('contacts', 'state', 'Oregon', ctx)).toEqual({ ok: true, props: { state: 'Oregon' } });
  });

  it('ida y vuelta con el portal: entran, un cambio acá sale a HubSpot y la próxima entrada no ve diferencias', async () => {
    Object.assign(portal.contacts.get('4001')!.properties, {
      mobilephone: '+54 9 261 555 0199',
      address: 'Av. San Martín 1200',
      state: 'Mendoza',
      zip: 'M5500',
      hs_timezone: 'america_slash_new_york',
    });
    const w = await live('c9-hs-props');
    const before = await contactOf(w.id, '4001');
    expect(before.row).toEqual({ mobile_phone: '+54 9 261 555 0199', street_address: 'Av. San Martín 1200', state: 'Mendoza', postal_code: 'M5500', time_zone: 'America/New_York' });
    expect(before.shadow).toMatchObject({ state: 'Mendoza', time_zone: 'America/New_York' });

    // La escritura a HubSpot prendida: cambiar la provincia y la zona acá los manda.
    expect((await previewOutbound(w.id)).ok).toBe(true);
    expect((await setOutboundMode(w.id, w.id, true)).ok).toBe(true);
    await updateContact(w.id, before.id, { state: 'San Juan', timeZone: 'Europe/Madrid' });
    expect(Number((await one<{ n: number }>("SELECT COUNT(*) AS n FROM crm_hubspot_outbox WHERE user_id = ? AND object = 'contact' AND record_id = ?", w.id, before.id))!.n)).toBe(1);
    await outboundPass(w.id);
    expect(portal.contacts.get('4001')!.properties).toMatchObject({ state: 'San Juan', hs_timezone: 'europe_slash_madrid', zip: 'M5500' });

    // Vuelve igual: sin conflictos y lo nuestro queda como está.
    await inboundPass(w.id);
    const after = await contactOf(w.id, '4001');
    expect(after.row).toMatchObject({ state: 'San Juan', time_zone: 'Europe/Madrid' });
    expect(after.shadow).toMatchObject({ state: 'San Juan', time_zone: 'Europe/Madrid' });
    const conflicts = await one<{ n: number }>('SELECT COUNT(*) AS n FROM crm_hubspot_sync_conflicts WHERE user_id = ?', w.id);
    expect(Number(conflicts!.n)).toBe(0);
  });
});
