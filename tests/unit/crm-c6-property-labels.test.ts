/**
 * CRM C6: nombres propios de las propiedades de fábrica (como "Edit property"
 * de HubSpot). Las claves de traducción que nombran cada propiedad, el `t` y
 * los mensajes del cliente con los nombres propios encima, y el acceso a
 * /api/crm/property-labels (anónimo, otro workspace, member, owner). Datos
 * inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import en from '@/messages/en/crm.json';
import es from '@/messages/es/crm.json';
import pt from '@/messages/pt/crm.json';
import {
  applyMessageOverrides,
  LABEL_ENTITIES,
  LABEL_PROPERTIES,
  cleanPropertyLabel,
  labelOverrides,
  listPropertyLabels,
  propertyLabelOverrides,
  PropertyLabelError,
  setPropertyLabel,
  withLabelOverrides,
} from '@/lib/crm-property-labels';
import type { SessionUser } from '@/lib/session';
import { makeUser } from './helpers';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const route = await import('@/app/api/crm/property-labels/route');

beforeEach(() => {
  session.user = null;
});

const post = (body: unknown) =>
  new NextRequest('http://x/api/crm/property-labels', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });

describe('nombres de propiedades: puros', () => {
  it('cada nombre propio cambia todas las claves que nombran esa propiedad, y solo esas', () => {
    const o = labelOverrides([
      { entity: 'contacts', property: 'lifecycleStage', label: 'Customer stage' },
      { entity: 'deals', property: 'priority', label: 'Urgency' },
      { entity: 'contacts', property: 'unknown', label: 'X' },
    ]);
    expect(o).toEqual({
      'contacts.form.lifecycle': 'Customer stage',
      'contacts.table.lifecycle': 'Customer stage',
      'listBar.contactLifecycle': 'Customer stage',
      'reportBuilder.fields.contact.lifecycle': 'Customer stage',
      'deals.form.priority': 'Urgency',
      'deals.table.priority': 'Urgency',
      'reportBuilder.fields.deal.priority': 'Urgency',
    });
  });

  it('el t con nombres propios devuelve el propio y delega el resto (has incluido)', () => {
    const base = Object.assign((key: string, values?: Record<string, string>) => `${key}${values ? JSON.stringify(values) : ''}`, {
      has: (key: string) => key.startsWith('contacts'),
    });
    const t = withLabelOverrides(base as never, { 'contacts.form.lifecycle': 'Customer stage' }) as unknown as typeof base;
    expect(t('contacts.form.lifecycle')).toBe('Customer stage');
    expect(t('contacts.form.email')).toBe('contacts.form.email');
    expect(t('x', { a: '1' })).toBe('x{"a":"1"}');
    expect(t.has('contacts.form.lifecycle')).toBe(true);
    // Sin nombres propios, el mismo t.
    expect(withLabelOverrides(base as never, {})).toBe(base);
  });

  it('los mensajes del cliente toman el nombre propio sin tocar el original ni crear claves nuevas', () => {
    const messages = { crm: { contacts: { form: { lifecycle: 'Lifecycle stage', email: 'Email' } } }, other: { a: 'b' } };
    const out = applyMessageOverrides(messages, { 'contacts.form.lifecycle': 'Customer stage', 'contacts.form.missing': 'X' }, 'crm');
    expect(out.crm.contacts.form.lifecycle).toBe('Customer stage');
    expect(out.crm.contacts.form.email).toBe('Email');
    expect((out.crm.contacts.form as Record<string, string>).missing).toBeUndefined();
    expect(messages.crm.contacts.form.lifecycle).toBe('Lifecycle stage');
    expect(out.other).toBe(messages.other);
  });

  it('limpia el nombre: invisibles, control, llaves y etiquetas, espacios, largo sin partir emojis', () => {
    expect(cleanPropertyLabel('  Customer\u200b   stage ')).toBe('Customer stage');
    expect(cleanPropertyLabel('x'.repeat(80))).toHaveLength(60);
    expect(cleanPropertyLabel('Stage {x} <b>')).toBe('Stage x b');
    expect(cleanPropertyLabel('\u0007\u200b ')).toBe('');
    expect(cleanPropertyLabel('...')).toBe('');
    expect(Array.from(cleanPropertyLabel(`${'a'.repeat(59)}\u{1F600}\u{1F600}`))).toHaveLength(60);
  });

  it('cada clave que nombra una propiedad existe como texto en en, es y pt', () => {
    for (const messages of [en, es, pt]) {
      for (const entity of LABEL_ENTITIES) {
        for (const keys of Object.values(LABEL_PROPERTIES[entity])) {
          for (const key of keys) {
            const value = key.split('.').reduce<unknown>((n, p) => (n && typeof n === 'object' ? (n as Record<string, unknown>)[p] : undefined), messages);
            expect(typeof value, key).toBe('string');
          }
        }
      }
    }
  });

  it('en el cliente un apóstrofo va doble (ICU), en el servidor tal cual', () => {
    const out = applyMessageOverrides({ crm: { deals: { form: { owner: 'Owner' } } } }, { 'deals.form.owner': "Rock'n owner" }, 'crm');
    expect(out.crm.deals.form.owner).toBe("Rock''n owner");
  });
});

describe('nombres de propiedades: guardar', () => {
  it('se guarda, se cambia, vacío vuelve al de siempre; una propiedad desconocida no', async () => {
    const u = await makeUser('c6-labels');
    await setPropertyLabel(u.id, 'contacts', 'lifecycleStage', 'Customer stage');
    expect(await propertyLabelOverrides(u.id)).toMatchObject({ 'contacts.form.lifecycle': 'Customer stage' });
    await setPropertyLabel(u.id, 'contacts', 'lifecycleStage', 'Stage');
    expect((await listPropertyLabels(u.id)).find((l) => l.property === 'lifecycleStage')?.label).toBe('Stage');
    await setPropertyLabel(u.id, 'contacts', 'lifecycleStage', '   ');
    expect(await listPropertyLabels(u.id)).toEqual([]);
    await expect(setPropertyLabel(u.id, 'contacts', 'dealType', 'X')).rejects.toBeInstanceOf(PropertyLabelError);
    await expect(setPropertyLabel(u.id, 'contacts', 'constructor', 'X')).rejects.toBeInstanceOf(PropertyLabelError);
  });
});

describe('nombres de propiedades: acceso a /api/crm/property-labels', () => {
  it('anónimo 401; member lee y no edita; owner edita; otro workspace no los ve', async () => {
    const w = await workspaceWithMember('c6-labels-route');
    expect((await route.GET()).status).toBe(401);
    expect((await route.POST(post({ entity: 'deals', property: 'priority', label: 'Urgency' }))).status).toBe(401);

    session.user = asOwner(w.owner);
    const res = await route.POST(post({ entity: 'deals', property: 'priority', label: 'Urgency' }));
    expect(res.status).toBe(200);
    expect(((await res.json()) as { labels: unknown[] }).labels).toEqual([{ entity: 'deals', property: 'priority', label: 'Urgency' }]);
    expect((await route.POST(post({ entity: 'deals', property: 'nope', label: 'X' }))).status).toBe(404);
    expect((await route.POST(post({ entity: 'leads', property: 'source', label: 'X' }))).status).toBe(400);
    expect((await route.POST(post({ entity: 'deals', property: 'priority', label: 'x'.repeat(200) }))).status).toBe(400);

    session.user = asMember(w.owner, w.member);
    const read = (await (await route.GET()).json()) as { labels: Array<{ label: string }> };
    expect(read.labels.map((l) => l.label)).toEqual(['Urgency']);
    expect((await route.POST(post({ entity: 'deals', property: 'priority', label: 'Mine' }))).status).toBe(403);

    session.user = asOwner(w.stranger);
    expect(((await (await route.GET()).json()) as { labels: unknown[] }).labels).toEqual([]);
  });
});
