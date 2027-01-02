/**
 * CRM › Calidad de datos: aviso a los admins suscritos cuando crecen los
 * problemas. La cuenta por tipo (puro), la primera corrida que solo guarda la
 * base, el aviso cuando un tipo crece (solo a admins con el aviso prendido, con
 * el link al tipo), el reclamo por hora, sin repetir uno sin leer, una base
 * vieja que no avisa y la ruta de avisos que acepta el evento. Datos inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createContact } from '@/lib/crm';
import { getDb } from '@/lib/db';
import type { SessionUser } from '@/lib/session';
import { addMember } from '@/lib/teams';
import { alertBody, alertHref, countIssues, grownKinds, parseCounts, runDataQualityAlerts } from '@/lib/crm-data-quality-alerts';
import { getCrmNotifyPrefs, setCrmNotifyPrefs } from '@/lib/crm-notify-prefs';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));
vi.mock('@/lib/email', async (orig) => ({ ...((await orig()) as object), sendEmail: async () => ({ ok: true }) }));

const prefsRoute = await import('@/app/api/crm/notify-prefs/route');

beforeEach(() => {
  session.user = null;
});

const HOUR = 3_600_000;
const uid = () => Math.random().toString(36).slice(2, 8);

async function dirtyContact(ws: string, firstName: string) {
  const c = await createContact(ws, { firstName: 'Ok', lastName: 'Name', email: `${uid()}@dqa.test` });
  // Directo en la base: el alta normal podría limpiarlo.
  await getDb().prepare('UPDATE crm_contacts SET first_name = ? WHERE id = ?').run(firstName, c.id);
  return c;
}

const alertsOf = (personId: string) =>
  getDb().prepare("SELECT id, title, body, href, read_at, source_id FROM notifications WHERE user_id = ? AND type = 'crm_data_quality' ORDER BY created_at").all(personId) as Promise<
    Array<{ id: string; title: string; body: string | null; href: string | null; read_at: string | null; source_id: string }>
  >;

describe('calidad de datos: cuenta y diferencia (puro)', () => {
  it('parseCounts se queda con tipos conocidos y enteros', () => {
    expect(parseCounts('{"whitespace":3,"nope":2,"email_case":-1,"dup_contacts":1.5,"capitalization":"2"}')).toEqual({ whitespace: 3 });
    expect(parseCounts('not json')).toEqual({});
    expect(parseCounts(null)).toEqual({});
  });

  it('grownKinds da solo lo que creció, en el orden de los tipos', () => {
    expect(grownKinds({ whitespace: 2, email_case: 5 }, { whitespace: 4, email_case: 1, dup_contacts: 1 })).toEqual([
      { kind: 'whitespace', added: 2, total: 4 },
      { kind: 'dup_contacts', added: 1, total: 1 },
    ]);
    expect(grownKinds({ whitespace: 2 }, { whitespace: 2 })).toEqual([]);
  });

  it('el link va al tipo que más creció; los duplicados a su página', () => {
    expect(alertHref([{ kind: 'whitespace', added: 1 }, { kind: 'phone_format', added: 3 }])).toBe('/app/crm/data-quality?kind=phone_format');
    expect(alertHref([{ kind: 'dup_contacts', added: 2 }])).toBe('/app/crm/contacts/duplicates');
    expect(alertHref([{ kind: 'dup_companies', added: 2 }])).toBe('/app/crm/companies/duplicates');
  });

  it('el cuerpo nombra cada tipo en el idioma de quien lo recibe', () => {
    const es = alertBody([{ kind: 'email_case', added: 2 }, { kind: 'dup_contacts', added: 1 }], 'es');
    expect(es).toContain('+2');
    expect(es).toContain('+1');
    expect(es).not.toContain('email_case');
    expect(alertBody([{ kind: 'email_case', added: 2 }], 'en')).not.toBe(alertBody([{ kind: 'email_case', added: 2 }], 'pt'));
  });
});

describe('calidad de datos: el cron de avisos', () => {
  it('base primero, aviso cuando crece, una vez por hora, sin repetir uno sin leer, y solo a admins suscritos', async () => {
    const w = await workspaceWithMember('dqa');
    const ws = w.owner.id;
    const admin = await makeUser('dqa-admin');
    await addMember(w.team.id, admin.id, 'admin');
    // Prendido: el owner y el member (que no es admin). El admin no lo prendió.
    await setCrmNotifyPrefs(w.owner.id, { dataQuality: { inbox: true } });
    await setCrmNotifyPrefs(w.member.id, { dataQuality: { inbox: true } });
    await dirtyContact(ws, 'zoe');

    const t0 = new Date(Date.now() + 10 * 86_400_000);
    await runDataQualityAlerts(t0);
    const base = (await getDb().prepare('SELECT counts FROM crm_dq_snapshots WHERE workspace_id = ?').get(ws)) as { counts: string } | undefined;
    expect(parseCounts(base?.counts)).toEqual(await countIssues(ws, getDb(), t0));
    expect(parseCounts(base?.counts).capitalization).toBeGreaterThanOrEqual(1);
    expect(await alertsOf(w.owner.id)).toHaveLength(0);

    // Aparecen dos problemas nuevos de mayúsculas.
    await dirtyContact(ws, 'ana');
    await dirtyContact(ws, 'LUIS');
    await runDataQualityAlerts(new Date(t0.getTime() + HOUR));
    const first = await alertsOf(w.owner.id);
    expect(first).toHaveLength(1);
    expect(first[0].href).toBe('/app/crm/data-quality?kind=capitalization');
    expect(first[0].source_id).toBe(ws);
    expect(first[0].title).toContain('2');
    expect(first[0].body).toContain('+2');
    expect(await alertsOf(w.member.id)).toHaveLength(0);
    expect(await alertsOf(admin.id)).toHaveLength(0);

    // Diez minutos después no se vuelve a contar (aunque haya otro).
    await dirtyContact(ws, 'eva');
    await runDataQualityAlerts(new Date(t0.getTime() + HOUR + 10 * 60_000));
    const snap = (await getDb().prepare('SELECT checked_at FROM crm_dq_snapshots WHERE workspace_id = ?').get(ws)) as { checked_at: string };
    expect(snap.checked_at).toBe(new Date(t0.getTime() + HOUR).toISOString());

    // A la hora siguiente crece, pero el aviso anterior sigue sin leer: no se repite.
    await runDataQualityAlerts(new Date(t0.getTime() + 2 * HOUR));
    expect(await alertsOf(w.owner.id)).toHaveLength(1);

    // Leído, el siguiente crecimiento avisa de nuevo.
    await getDb().prepare('UPDATE notifications SET read_at = ? WHERE id = ?').run(new Date().toISOString(), first[0].id);
    await dirtyContact(ws, 'max');
    await runDataQualityAlerts(new Date(t0.getTime() + 3 * HOUR));
    expect(await alertsOf(w.owner.id)).toHaveLength(2);

    // Bajar no avisa.
    await getDb().prepare("UPDATE crm_contacts SET first_name = 'Fixed' WHERE user_id = ?").run(ws);
    await runDataQualityAlerts(new Date(t0.getTime() + 4 * HOUR));
    expect(await alertsOf(w.owner.id)).toHaveLength(2);

    // Una base de hace más de dos días (nadie lo tenía prendido) solo se renueva.
    await getDb().prepare('UPDATE notifications SET read_at = ? WHERE user_id = ?').run(new Date().toISOString(), w.owner.id);
    await dirtyContact(ws, 'sol');
    await runDataQualityAlerts(new Date(t0.getTime() + 4 * HOUR + 3 * 86_400_000));
    expect(await alertsOf(w.owner.id)).toHaveLength(2);
  });

  it('apagado, nadie recibe nada y el workspace no se cuenta', async () => {
    const w = await workspaceWithMember('dqa-off');
    await dirtyContact(w.owner.id, 'zoe');
    await runDataQualityAlerts(new Date(Date.now() + 20 * 86_400_000));
    expect(await getDb().prepare('SELECT 1 FROM crm_dq_snapshots WHERE workspace_id = ?').get(w.owner.id)).toBeUndefined();
    expect(await alertsOf(w.owner.id)).toHaveLength(0);
  });
});

describe('calidad de datos: el evento en los avisos del CRM', () => {
  it('empieza apagado y la ruta lo prende y lo apaga para quien lo pide', async () => {
    const w = await workspaceWithMember('dqa-route');
    expect((await getCrmNotifyPrefs(w.owner.id)).dataQuality).toEqual({ inbox: false, email: false });
    const put = (body: unknown) =>
      prefsRoute.PUT(new NextRequest('http://localhost/api/crm/notify-prefs', { method: 'PUT', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }));

    expect((await put({ dataQuality: { inbox: true } })).status).toBe(401);
    session.user = asOwner(w.owner);
    const on = (await (await put({ dataQuality: { inbox: true } })).json()) as { prefs: { dataQuality: { inbox: boolean } }; adminOnlyEvents: string[] };
    expect(on.prefs.dataQuality.inbox).toBe(true);
    expect(on.adminOnlyEvents).toContain('dataQuality');
    // Son de cada persona: el member sigue con lo suyo.
    expect((await getCrmNotifyPrefs(w.member.id)).dataQuality.inbox).toBe(false);
    session.user = asMember(w.owner, w.member);
    expect((await put({ dataQuality: { inbox: 'yes' } })).status).toBe(400);
    session.user = asOwner(w.owner);
    const off = (await (await put({ dataQuality: { inbox: false, email: false } })).json()) as { prefs: { dataQuality: { inbox: boolean; email: boolean } } };
    expect(off.prefs.dataQuality).toEqual({ inbox: false, email: false });
  });
});
