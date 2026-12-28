import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { createContact, getContact, updateContact } from '@/lib/crm';
import { listAdditionalEmails } from '@/lib/crm-contact-email';
import { resetFakeHubspotPortal, seedSyncPortal, type FakeHubspotPortal } from '@/lib/hubspot/fake-portal';
import { connectSync } from '@/lib/crm-hubspot-sync/connection';
import { getInbound, runInboundStep, startInbound } from '@/lib/crm-hubspot-sync/inbound';
import { additionalEmailsText, emptyPlan, localValues, mapRecord } from '@/lib/crm-hubspot-sync/inbound-map';
import { previewOutbound, runOutboundStep, setOutboundMode } from '@/lib/crm-hubspot-sync/outbound';
import { conflictDetail, resolveConflict } from '@/lib/crm-hubspot-sync/conflicts';
import { makeUser } from './helpers';

/**
 * Emails adicionales en el sync de dos vías con HubSpot (hs_additional_emails),
 * contra la cuenta falsa de lib/hubspot/fake-portal.ts. Nunca se llama a un
 * HubSpot real.
 */

const KEY = 'pat-na1-additional-emails';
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
const linkOf = (ws: string, hubspotId: string) =>
  db().prepare("SELECT record_id, shadow FROM crm_hubspot_links WHERE user_id = ? AND object = 'contact' AND hubspot_id = ?").get(ws, hubspotId) as Promise<
    { record_id: string; shadow: string } | undefined
  >;

/** La propiedad como la define HubSpot; `writable` decide si la cuenta deja escribirla. */
function defineAdditionalEmails(writable: boolean) {
  portal.props.contacts.push({
    name: 'hs_additional_emails',
    label: 'Additional email addresses',
    type: 'enumeration',
    fieldType: 'checkbox',
    groupName: 'contactinformation',
    hubspotDefined: true,
    readOnlyValue: !writable,
  });
}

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
  portal.owners.get('81')!.email = w.email;
  expect((await connectSync(w.id, w.id, KEY)).ok).toBe(true);
  expect((await startInbound(w.id, w.id)).ok).toBe(true);
  await inboundPass(w.id);
  expect((await getInbound(w.id)).state).toBe('live');
  return w;
}

async function writing(label: string) {
  const w = await live(label);
  expect((await previewOutbound(w.id)).ok).toBe(true);
  expect((await setOutboundMode(w.id, w.id, true)).ok).toBe(true);
  portal.calls.length = 0;
  return w;
}

describe('hs_additional_emails: el texto que se compara', () => {
  it('sin el principal, en minúsculas, sin repetidos y ordenado (el orden no es una diferencia)', () => {
    expect(additionalEmailsText(['B@x.test', 'a@x.test', 'b@x.test', 'Main@x.test', 'no-email'], 'main@x.test')).toBe('a@x.test;b@x.test');
    const remote = mapRecord('contacts', { email: 'Main@x.test', hs_additional_emails: 'z@x.test;A@x.test' }, emptyPlan()).values;
    expect(remote.additional_emails).toBe('a@x.test;z@x.test');
    expect(localValues('contacts', { email: 'main@x.test', additional_emails: 'Z@x.test;a@x.test' }).additional_emails).toBe('a@x.test;z@x.test');
    // Sin leer los adicionales (otra consulta) el campo no cuenta: no es "se borraron".
    expect('additional_emails' in localValues('contacts', { email: 'main@x.test' })).toBe(false);
  });
});

describe('hs_additional_emails: de HubSpot a zerosoft', () => {
  it('trae los adicionales al vincular y los cambios de después; uno que ya es de otro contacto no se toca', async () => {
    portal.edit('contacts', '4001', { hs_additional_emails: 'mara.home@northwind-parts.example;MARA2@northwind-parts.example' });
    const w = await live('hsae-in');
    const mara = (await linkOf(w.id, '4001'))!;
    expect((await listAdditionalEmails(w.id, mara.record_id)).sort()).toEqual(['mara.home@northwind-parts.example', 'mara2@northwind-parts.example']);

    // Otro contacto nuestro ya tiene uno de los que agrega HubSpot.
    const other = await createContact(w.id, { firstName: 'Otra', email: 'shared@northwind-parts.example' });
    portal.edit('contacts', '4001', { hs_additional_emails: 'mara.home@northwind-parts.example;shared@northwind-parts.example' });
    await inboundPass(w.id);
    expect(await listAdditionalEmails(w.id, mara.record_id)).toEqual(['mara.home@northwind-parts.example']);
    expect((await getContact(w.id, other.id))!.contact.email).toBe('shared@northwind-parts.example');
    // El shadow es lo que quedó acá: el salteado no vuelve a HubSpot como "lo sacaron acá".
    expect(JSON.parse((await linkOf(w.id, '4001'))!.shadow).additional_emails).toBe('mara.home@northwind-parts.example');
  });

  it('si HubSpot pasa un adicional a principal, deja de estar repetido en la lista', async () => {
    portal.edit('contacts', '4001', { hs_additional_emails: 'second@northwind-parts.example' });
    const w = await live('hsae-swap');
    const mara = (await linkOf(w.id, '4001'))!;
    portal.edit('contacts', '4001', { email: 'second@northwind-parts.example', hs_additional_emails: 'mara@northwind-parts.example' });
    await inboundPass(w.id);
    const d = (await getContact(w.id, mara.record_id))!;
    expect(d.contact.email).toBe('second@northwind-parts.example');
    expect(d.additionalEmails).toEqual(['mara@northwind-parts.example']);
  });
});

describe('hs_additional_emails: de zerosoft a HubSpot', () => {
  it('agregar un adicional acá encola el contacto y lo escribe allá si la propiedad se puede escribir', async () => {
    defineAdditionalEmails(true);
    const w = await writing('hsae-out');
    const mara = (await linkOf(w.id, '4001'))!;
    await updateContact(w.id, mara.record_id, { additionalEmails: ['Work@northwind-parts.example'] });
    expect(Number(((await db().prepare("SELECT COUNT(*) AS n FROM crm_hubspot_outbox WHERE user_id = ? AND object = 'contact' AND record_id = ?").get(w.id, mara.record_id)) as { n: number }).n)).toBe(1);
    await outboundPass(w.id);
    expect(portal.contacts.get('4001')!.properties.hs_additional_emails).toBe('work@northwind-parts.example');
    expect(JSON.parse((await linkOf(w.id, '4001'))!.shadow).additional_emails).toBe('work@northwind-parts.example');
  });

  it('si la cuenta la tiene de solo lectura no se manda (los demás campos sí) y no se pierde nada', async () => {
    defineAdditionalEmails(false);
    const w = await writing('hsae-ro');
    const mara = (await linkOf(w.id, '4001'))!;
    await updateContact(w.id, mara.record_id, { additionalEmails: ['work@northwind-parts.example'], jobTitle: 'CFO' });
    await outboundPass(w.id);
    expect(portal.contacts.get('4001')!.properties.jobtitle).toBe('CFO');
    expect(portal.contacts.get('4001')!.properties.hs_additional_emails ?? '').toBe('');
    expect(await listAdditionalEmails(w.id, mara.record_id)).toEqual(['work@northwind-parts.example']);
  });
});

describe('hs_additional_emails: conflictos', () => {
  it('cambiados de los dos lados queda lo nuestro como conflicto; elegir HubSpot escribe su lista', async () => {
    portal.edit('contacts', '4001', { hs_additional_emails: 'base@northwind-parts.example' });
    const w = await live('hsae-conf');
    const mara = (await linkOf(w.id, '4001'))!;
    await updateContact(w.id, mara.record_id, { additionalEmails: ['ours@northwind-parts.example'] });
    portal.edit('contacts', '4001', { hs_additional_emails: 'theirs@northwind-parts.example' });
    await inboundPass(w.id);
    expect(await listAdditionalEmails(w.id, mara.record_id)).toEqual(['ours@northwind-parts.example']);
    const detail = await conflictDetail(w.id, 'contact', mara.record_id);
    expect(detail.ok).toBe(true);
    if (detail.ok) expect(detail.values.find((v) => v.field === 'additional_emails')).toMatchObject({ here: 'ours@northwind-parts.example', hubspot: 'theirs@northwind-parts.example' });
    const res = await resolveConflict(w.id, 'contact', mara.record_id, { additional_emails: 'hubspot' });
    expect(res.ok).toBe(true);
    expect(await listAdditionalEmails(w.id, mara.record_id)).toEqual(['theirs@northwind-parts.example']);
  });
});
