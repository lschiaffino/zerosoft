/**
 * CRM — calidad de datos: qué cuenta como problema de formato y su corrección,
 * corregir uno o todos (siempre del valor guardado, solo en el workspace
 * propio), uso de las propiedades propias y quién puede usar la ruta (solo
 * admins). Datos inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createCompany, createContact, createCustomField } from '@/lib/crm';
import { applyFixes, badCase, checkField, formattingIssues, propertyUsage, titleCase, validPhone } from '@/lib/crm-data-quality';
import { getDb } from '@/lib/db';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const route = await import('@/app/api/crm/data-quality/route');

beforeEach(() => {
  session.user = null;
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const post = (body: unknown) =>
  new NextRequest('http://localhost/api/crm/data-quality', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });

/** Escribe valores sucios directo (el alta normal podría limpiarlos). */
async function dirty(table: 'crm_contacts' | 'crm_companies', id: string, values: Record<string, string>) {
  const cols = Object.keys(values);
  await getDb()
    .prepare(`UPDATE ${table} SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`)
    .run(...cols.map((c) => values[c]), id);
}

describe('checkField', () => {
  it('detecta espacios de más y los colapsa', () => {
    expect(checkField('contact', 'first_name', '  Ana ')).toEqual({ kind: 'whitespace', suggestion: 'Ana' });
    expect(checkField('company', 'name', 'Acme  Labs')).toEqual({ kind: 'whitespace', suggestion: 'Acme Labs' });
  });

  it('nombres de contacto todo en minúsculas o mayúsculas', () => {
    expect(checkField('contact', 'last_name', 'perez-gomez')).toEqual({ kind: 'capitalization', suggestion: 'Perez-Gomez' });
    expect(checkField('contact', 'first_name', 'MARÍA JOSÉ')).toEqual({ kind: 'capitalization', suggestion: 'María José' });
    expect(checkField('contact', 'last_name', "o'neil")).toEqual({ kind: 'capitalization', suggestion: "O'Neil" });
    // Espacios y mayúsculas juntos: una sola corrección con las dos cosas.
    expect(checkField('contact', 'first_name', ' juan ')).toEqual({ kind: 'whitespace', suggestion: 'Juan' });
    // Lo que está bien o es una inicial no se toca.
    expect(checkField('contact', 'first_name', 'Ana')).toBeNull();
    expect(checkField('contact', 'first_name', 'J')).toBeNull();
    expect(checkField('contact', 'last_name', 'McDonald')).toBeNull();
    // Los nombres de empresa en mayúsculas se respetan (siglas).
    expect(checkField('company', 'name', 'IBM')).toBeNull();
  });

  it('emails: mayúsculas, espacios e inválidos', () => {
    expect(checkField('contact', 'email', 'Ana@Example.com')).toEqual({ kind: 'email_case', suggestion: 'ana@example.com' });
    expect(checkField('contact', 'email', ' ana@example.com')).toEqual({ kind: 'whitespace', suggestion: 'ana@example.com' });
    expect(checkField('contact', 'email', 'ana@example')).toEqual({ kind: 'email_invalid', suggestion: null });
    expect(checkField('contact', 'email', 'ana example.com')).toEqual({ kind: 'email_invalid', suggestion: null });
    expect(checkField('contact', 'email', 'ana@example.com')).toBeNull();
    expect(checkField('contact', 'email', '')).toBeNull();
  });

  it('dominios con protocolo, www o ruta', () => {
    expect(checkField('company', 'domain', 'https://www.Acme.io/about')).toEqual({ kind: 'domain_format', suggestion: 'acme.io' });
    expect(checkField('company', 'domain', 'acme.io')).toBeNull();
  });

  it('teléfonos: letras, muy cortos o muy largos son inválidos; espacios de más se colapsan', () => {
    for (const ok of ['+54 9 11 5555-1234', '(011) 4555-1234', '+1 415.555.0100', '011/4555-1234', '+44 20 7946 0958 ext. 12', '555-0100 x99', '5551234']) {
      expect(validPhone(ok), ok).toBe(true);
      expect(checkField('contact', 'phone', ok), ok).toBeNull();
    }
    for (const bad of ['llamar a la tarde', '12345', '+54 11 5555 1234 5678 99', 'N/A', '11-5555-12a4', '54+11 5555 1234']) {
      expect(validPhone(bad), bad).toBe(false);
      expect(checkField('contact', 'phone', bad), bad).toEqual({ kind: 'phone_invalid', suggestion: null });
    }
    expect(checkField('company', 'phone', ' +54  11 5555-1234 ')).toEqual({ kind: 'whitespace', suggestion: '+54 11 5555-1234' });
    expect(checkField('company', 'phone', '')).toBeNull();
  });

  it('titleCase y badCase', () => {
    expect(titleCase('ana maría')).toBe('Ana María');
    expect(badCase('ab')).toBe(true);
    expect(badCase('Ab')).toBe(false);
    expect(badCase('a.')).toBe(false);
  });
});

describe('formattingIssues y applyFixes', () => {
  it('lista los problemas del workspace y corrige uno o todos los de un tipo', async () => {
    const owner = await makeUser('dq-fix');
    const other = await makeUser('dq-other');
    const a = await createContact(owner.id, { firstName: 'x', lastName: 'y', email: 'a1@dq.test' });
    const b = await createContact(owner.id, { firstName: 'x', lastName: 'y', email: 'b1@dq.test' });
    const c = await createCompany(owner.id, { name: 'Acme', domain: 'acme-dq.test' });
    await dirty('crm_contacts', a.id, { first_name: 'lucía', last_name: ' Romero', email: 'A1@DQ.test' });
    await dirty('crm_contacts', b.id, { first_name: 'PEDRO', last_name: 'Ruiz', email: 'b1@dq' });
    await dirty('crm_companies', c.id, { domain: 'http://www.acme-dq.test/' });
    const foreign = await createContact(other.id, { firstName: 'x', lastName: 'y', email: 'f1@dq.test' });
    await dirty('crm_contacts', foreign.id, { first_name: 'zoe' });

    const issues = await formattingIssues(owner.id);
    const key = (i: { id: string; field: string; kind: string }) => `${i.id}:${i.field}:${i.kind}`;
    expect(issues.map(key).sort()).toEqual(
      [`${a.id}:first_name:capitalization`, `${a.id}:last_name:whitespace`, `${a.id}:email:email_case`, `${b.id}:first_name:capitalization`, `${b.id}:email:email_invalid`, `${c.id}:domain:domain_format`].sort(),
    );

    // Uno: el id de otro workspace no se toca aunque venga en el pedido.
    const one = await applyFixes(owner.id, { targets: [{ entity: 'contact', id: a.id, field: 'first_name' }, { entity: 'contact', id: foreign.id, field: 'first_name' }] }, 'admin@dq.test');
    expect(one).toEqual({ fixed: 1, failed: 0 });
    const rowA = (await getDb().prepare('SELECT first_name, last_name FROM crm_contacts WHERE id = ?').get(a.id)) as { first_name: string; last_name: string };
    expect(rowA).toEqual({ first_name: 'Lucía', last_name: ' Romero' });
    const rowF = (await getDb().prepare('SELECT first_name FROM crm_contacts WHERE id = ?').get(foreign.id)) as { first_name: string };
    expect(rowF.first_name).toBe('zoe');
    // Queda en el historial de la propiedad.
    const hist = (await getDb()
      .prepare("SELECT old_value, new_value, actor_email FROM crm_property_events WHERE entity_id = ? AND field = 'first_name'")
      .all(a.id)) as Array<{ old_value: string; new_value: string; actor_email: string }>;
    expect(hist).toEqual([{ old_value: 'lucía', new_value: 'Lucía', actor_email: 'admin@dq.test' }]);

    // Todos los de un tipo.
    expect(await applyFixes(owner.id, { kind: 'capitalization' }, 'admin@dq.test')).toEqual({ fixed: 1, failed: 0 });
    expect(await applyFixes(owner.id, { kind: 'domain_format' }, 'admin@dq.test')).toEqual({ fixed: 1, failed: 0 });
    // El inválido no tiene arreglo automático.
    expect(await applyFixes(owner.id, { kind: 'email_invalid' }, 'admin@dq.test')).toEqual({ fixed: 0, failed: 0 });
    const left = (await formattingIssues(owner.id)).map((i) => `${i.id}:${i.kind}`).sort();
    expect(left).toEqual([`${a.id}:email_case`, `${a.id}:whitespace`, `${b.id}:email_invalid`].sort());
    const company = (await getDb().prepare('SELECT domain FROM crm_companies WHERE id = ?').get(c.id)) as { domain: string };
    expect(company.domain).toBe('acme-dq.test');
  });
});

describe('teléfonos en formattingIssues y applyFixes', () => {
  it('lista los teléfonos inválidos de contactos y empresas; los espacios se corrigen, lo inválido no', async () => {
    const owner = await makeUser('dq-phone');
    const a = await createContact(owner.id, { firstName: 'Ana', lastName: 'Paz', email: 'a-ph@dq.test' });
    const b = await createContact(owner.id, { firstName: 'Bea', lastName: 'Sol', email: 'b-ph@dq.test' });
    const c = await createCompany(owner.id, { name: 'Phone Co', domain: 'phone-dq.test' });
    await dirty('crm_contacts', a.id, { phone: 'call after 5' });
    await dirty('crm_contacts', b.id, { phone: '+1  415 555 0100' });
    await dirty('crm_companies', c.id, { phone: '123' });
    const key = (i: { id: string; field: string; kind: string }) => `${i.id}:${i.field}:${i.kind}`;
    const issues = (await formattingIssues(owner.id)).map(key).sort();
    expect(issues).toEqual([`${a.id}:phone:phone_invalid`, `${b.id}:phone:whitespace`, `${c.id}:phone:phone_invalid`].sort());
    expect(await applyFixes(owner.id, { kind: 'phone_invalid' }, 'admin@dq.test')).toEqual({ fixed: 0, failed: 0 });
    expect(await applyFixes(owner.id, { targets: [{ entity: 'contact', id: b.id, field: 'phone' }] }, 'admin@dq.test')).toEqual({ fixed: 1, failed: 0 });
    const row = (await getDb().prepare('SELECT phone FROM crm_contacts WHERE id = ?').get(b.id)) as { phone: string };
    expect(row.phone).toBe('+1 415 555 0100');
  });
});

describe('propertyUsage', () => {
  it('cuenta los registros con valor de cada propiedad, la menos usada primero', async () => {
    const owner = await makeUser('dq-props');
    await createCustomField(owner.id, { entity: 'contacts', name: 'shoe_size', label: 'Shoe size', type: 'number' });
    await createCustomField(owner.id, { entity: 'contacts', name: 'nickname', label: 'Nickname', type: 'text' });
    await createContact(owner.id, { firstName: 'A', email: 'p1@dq.test', custom: { nickname: 'Al' } });
    await createContact(owner.id, { firstName: 'B', email: 'p2@dq.test', custom: { nickname: '  ' } });
    const usage = await propertyUsage(owner.id);
    expect(usage.map((u) => [u.name, u.filled, u.total])).toEqual([
      ['shoe_size', 0, 2],
      ['nickname', 1, 2],
    ]);
  });
});

describe('ruta /api/crm/data-quality', () => {
  it('solo admins: anónimo 401, miembro 403, owner corrige', async () => {
    const w = await workspaceWithMember('dq-route');
    const c = await createContact(w.owner.id, { firstName: 'x', email: 'r1@dq.test' });
    await dirty('crm_contacts', c.id, { first_name: 'ROSA' });

    expect((await route.GET()).status).toBe(401);
    session.user = asMember(w.owner, w.member);
    expect((await route.GET()).status).toBe(403);
    expect((await route.POST(post({ kind: 'capitalization' }))).status).toBe(403);

    session.user = asOwner(w.owner);
    const list = (await (await route.GET()).json()) as { issues: Array<{ id: string; suggestion: string }> };
    expect(list.issues.find((i) => i.id === c.id)?.suggestion).toBe('Rosa');
    expect((await route.POST(post({ kind: 'nope' }))).status).toBe(400);
    const res = await route.POST(post({ targets: [{ entity: 'contact', id: c.id, field: 'first_name' }] }));
    expect(await res.json()).toEqual({ fixed: 1, failed: 0 });

    // Otro workspace no ve ni corrige nada de este.
    session.user = asOwner(w.stranger);
    const theirs = (await (await route.GET()).json()) as { issues: unknown[] };
    expect(theirs.issues).toEqual([]);
  });
});
