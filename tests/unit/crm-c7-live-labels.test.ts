/**
 * CRM C7: nombres de propiedades y opciones en vivo. POST /api/crm/live trae,
 * con cada firma de tabla o ficha, `labels`: la firma de los nombres propios de
 * las propiedades de fábrica y de las opciones del workspace; `{ settings:
 * true }` trae solo eso (páginas sin tabla ni ficha en vivo). Cambia cuando un
 * admin renombra (lo que ya leen en Ajustes › Datos, más las propiedades
 * propias que cada uno ve) y nunca por lo de otro workspace. Accesos: anónimo,
 * otro workspace, member sin acceso a un registro, member con un campo oculto,
 * owner. Datos inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createContact, createCustomField } from '@/lib/crm';
import { MEMBER_SUBJECT, setFieldPermissions } from '@/lib/crm-field-perms';
import { setMemberVisibility } from '@/lib/crm-visibility';
import { setPropertyLabel } from '@/lib/crm-property-labels';
import { addOption, updateOption } from '@/lib/crm-property-options';
import { labelsChanged, liveActions, liveShared, nextLiveRequest, seedLabels } from '@/components/crm/crmLiveShared';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const route = await import('@/app/api/crm/live/route');

beforeEach(() => {
  session.user = null;
});

const post = (body: unknown) =>
  route.POST(new NextRequest('http://x/api/crm/live', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }));

async function live(body: unknown): Promise<{ sig: string; labels: string }> {
  const res = await post(body);
  expect(res.status).toBe(200);
  return (await res.json()) as { sig: string; labels: string };
}

describe('nombres en vivo: /api/crm/live', () => {
  it('anónimo 401; el cuerpo de solo ajustes es { settings: true }', async () => {
    expect((await post({ settings: true })).status).toBe(401);
    session.user = asOwner((await workspaceWithMember('c7-live-anon')).owner);
    expect((await post({ settings: false })).status).toBe(400);
    expect((await post({ settings: 'yes' })).status).toBe(400);
  });

  it('cambia al renombrar una propiedad o una opción y vuelve al de siempre; tablas y fichas traen la misma', async () => {
    const w = await workspaceWithMember('c7-live-owner');
    const ws = w.owner.id;
    const contact = await createContact(ws, { firstName: 'Live' });
    session.user = asOwner(w.owner);
    const base = await live({ settings: true });
    expect(base.sig).toBe(base.labels);
    expect((await live({ list: 'contacts', ids: [contact.id] })).labels).toBe(base.labels);
    expect((await live({ record: { kind: 'contact', id: contact.id } })).labels).toBe(base.labels);

    const listBefore = (await live({ list: 'contacts', ids: [contact.id] })).sig;
    await setPropertyLabel(ws, 'contacts', 'lifecycleStage', 'Customer stage');
    const renamed = (await live({ settings: true })).labels;
    expect(renamed).not.toBe(base.labels);
    const listAfter = await live({ list: 'contacts', ids: [contact.id] });
    expect(listAfter.labels).toBe(renamed);
    // Renombrar la propiedad no cambia la firma de la tabla (los datos son los mismos).
    expect(listAfter.sig).toBe(listBefore);
    await setPropertyLabel(ws, 'contacts', 'lifecycleStage', '');
    expect((await live({ settings: true })).labels).toBe(base.labels);

    await updateOption(ws, 'priority', 'high', { label: 'Hot' });
    const optionRenamed = (await live({ settings: true })).labels;
    expect(optionRenamed).not.toBe(base.labels);
    await addOption(ws, 'source', 'Partner');
    expect((await live({ settings: true })).labels).not.toBe(optionRenamed);
  });

  it('member sin acceso a un registro y member con un campo oculto ven la misma firma de nombres; otro workspace no la mueve', async () => {
    const w = await workspaceWithMember('c7-live-member');
    const ws = w.owner.id;
    await setMemberVisibility(ws, 'mine');
    const secret = await createCustomField(ws, { entity: 'contacts', name: 'secret', label: 'Secret', type: 'text' });
    await setFieldPermissions(ws, secret.id, [{ subject: MEMBER_SUBJECT, access: 'hidden' }]);
    const theirs = await createContact(ws, { firstName: 'Theirs', ownerId: w.friend.id });

    session.user = asOwner(w.owner);
    const owner = (await live({ settings: true })).labels;
    session.user = asMember(w.owner, w.member);
    // La firma incluye las propiedades propias que cada uno ve (C8): el owner ve la oculta, el member no.
    const member = (await live({ settings: true })).labels;
    expect(member).not.toBe(owner);
    // Un nombre propio sí lo ven los dos: mueve las dos firmas.
    await setPropertyLabel(ws, 'deals', 'priority', 'Urgency');
    const memberRenamed = (await live({ settings: true })).labels;
    expect(memberRenamed).not.toBe(member);
    // La ficha que no ve: 404 como siempre, sin firma de nada.
    const hidden = await post({ record: { kind: 'contact', id: theirs.id } });
    expect(hidden.status).toBe(404);
    expect(await hidden.json()).not.toHaveProperty('labels');

    // Otro workspace renombra: la de este no se mueve.
    await setPropertyLabel(w.stranger.id, 'deals', 'source', 'Channel');
    await updateOption(w.stranger.id, 'lifecycle', 'lead', { label: 'Prospect' });
    expect((await live({ settings: true })).labels).toBe(memberRenamed);
    session.user = asOwner(w.stranger);
    expect((await live({ settings: true })).labels).not.toBe(memberRenamed);
  });
});

describe('nombres en vivo: la pestaña recarga una sola vez por cambio', () => {
  it('la primera firma solo se guarda; la misma no recarga; una distinta sí, una vez', () => {
    Object.assign(liveShared, { labels: null, applied: 0, sent: 0 });
    expect(labelsChanged(undefined)).toBe(false);
    expect(labelsChanged('a')).toBe(false);
    expect(labelsChanged('a')).toBe(false);
    expect(labelsChanged('b')).toBe(true);
    // Otro sondeo de la misma pestaña que ve la misma firma nueva no vuelve a recargar.
    expect(labelsChanged('b')).toBe(false);
  });

  it('una respuesta que salió antes y llegó después no vuelve la firma atrás', () => {
    Object.assign(liveShared, { labels: 'old', applied: 0, sent: 0 });
    const early = nextLiveRequest();
    const late = nextLiveRequest();
    expect(labelsChanged('new', late)).toBe(true);
    expect(labelsChanged('old', early)).toBe(false);
    expect(liveShared.labels).toBe('new');
    expect(labelsChanged('new', nextLiveRequest())).toBe(false);
  });

  it('la firma con la que se armó el layout es el punto de partida', () => {
    Object.assign(liveShared, { labels: null, applied: 0, sent: 0 });
    seedLabels('render');
    // Renombrada entre el render y el primer sondeo: se aplica.
    expect(labelsChanged('renamed', nextLiveRequest())).toBe(true);
    seedLabels(undefined);
    expect(liveShared.labels).toBe('renamed');
  });

  it('sin recargar dos veces: la recarga por nombres cubre la de la vista si es la misma', () => {
    // Tabla (sin onChange propio): un cambio de nombres y de datos a la vez, una recarga.
    expect(liveActions({ renamed: true, dataChanged: true, refreshIsChange: true })).toEqual({ refresh: true, change: false });
    // Vista previa (recarga sus datos aparte): las dos.
    expect(liveActions({ renamed: true, dataChanged: true, refreshIsChange: false })).toEqual({ refresh: true, change: true });
    expect(liveActions({ renamed: false, dataChanged: true, refreshIsChange: true })).toEqual({ refresh: false, change: true });
    expect(liveActions({ renamed: true, dataChanged: false, refreshIsChange: false })).toEqual({ refresh: true, change: false });
    expect(liveActions({ renamed: false, dataChanged: false, refreshIsChange: false })).toEqual({ refresh: false, change: false });
  });
});
