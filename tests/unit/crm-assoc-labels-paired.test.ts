/**
 * CRM: etiquetas de asociación pareadas, como las de HubSpot ("Jefe de" de un
 * lado, "Reporta a" del otro). Los datos son inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import {
  assocLabelOptions,
  assocLabelSide,
  createAssociationLabel,
  customLabelValue,
  labelDisplayName,
  listAssociationLabels,
  objectLabelPair,
  objectLabelSide,
  renameAssociationLabel,
} from '@/lib/crm-assoc-labels';
import { createObject, createRecord, linkRecord, recordsLinkedTo } from '@/lib/crm-objects';
import { CrmRefError } from '@/lib/crm-refs';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));

const labelsRoute = await import('@/app/api/crm/association-labels/route');

beforeEach(() => {
  session.user = null;
});

const json = (method: string, body: unknown) =>
  new NextRequest('http://x/api/crm/association-labels', { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

describe('etiquetas pareadas: reglas puras', () => {
  it('muestra el nombre de cada lado, o los dos juntos donde no hay un lado', () => {
    const paired = { name: 'Jefe de', inverse_name: 'Reporta a' };
    expect(labelDisplayName(paired, 'name')).toBe('Jefe de');
    expect(labelDisplayName(paired, 'inverse')).toBe('Reporta a');
    expect(labelDisplayName(paired)).toBe('Jefe de / Reporta a');
    // Sin nombre inverso, el mismo de los dos lados.
    for (const side of ['name', 'inverse', 'both'] as const) expect(labelDisplayName({ name: 'Decisor', inverse_name: '' }, side)).toBe('Decisor');
  });

  it('cada tarjeta de un par fijo muestra el nombre que describe a los registros que lista', () => {
    expect(assocLabelSide('contact_company', 'contact')).toBe('name');
    expect(assocLabelSide('contact_company', 'company')).toBe('inverse');
    expect(assocLabelSide('deal_contact', 'contact')).toBe('name');
    expect(assocLabelSide('deal_contact', 'deal')).toBe('inverse');
    expect(assocLabelSide('deal_company', 'company')).toBe('name');
    expect(assocLabelSide('deal_company', 'deal')).toBe('inverse');
  });

  it('objetos propios: desde un registro del objeto el principal, desde la otra punta el inverso', () => {
    expect(objectLabelSide('veh', 'veh', null, false)).toBe('name');
    expect(objectLabelSide('veh', null, 'veh', false)).toBe('inverse');
    expect(objectLabelSide('veh', 'contract', 'veh', true)).toBe('inverse');
    // Entre dos registros del mismo objeto decide quién guardó el vínculo.
    expect(objectLabelSide('emp', 'emp', 'emp', true)).toBe('name');
    expect(objectLabelSide('emp', 'emp', 'emp', false)).toBe('inverse');
  });

  it('las opciones del selector llevan el nombre del lado pedido', () => {
    const rows = [{ id: 'a', pair: 'deal_contact' as const, name: 'Decisor', inverse_name: 'Deal que decide' }];
    expect(assocLabelOptions('deal_contact', rows, (k) => k, 'inverse')).toEqual([{ value: 'custom:a', label: 'Deal que decide' }]);
    expect(assocLabelOptions('deal_contact', rows, (k) => k, 'name')).toEqual([{ value: 'custom:a', label: 'Decisor' }]);
    expect(assocLabelOptions('deal_contact', rows, (k) => k)).toEqual([{ value: 'custom:a', label: 'Decisor / Deal que decide' }]);
  });
});

describe('etiquetas pareadas: datos y API', () => {
  it('se crean con el nombre inverso, se cambia uno sin tocar el otro y vacío lo saca', async () => {
    const ws = (await makeUser('paired-labels-data')).id;
    const row = await createAssociationLabel(ws, 'deal_contact', 'Decisor', undefined, '  Deal   que decide ');
    expect(row).toMatchObject({ name: 'Decisor', inverse_name: 'Deal que decide' });
    // Igual al principal cuenta como sin nombre inverso.
    expect((await createAssociationLabel(ws, 'deal_contact', 'Firmante', undefined, 'firmante')).inverse_name).toBe('');

    expect(await renameAssociationLabel(ws, row.id, 'Quien decide')).toMatchObject({ name: 'Quien decide', inverse_name: 'Deal que decide' });
    expect(await renameAssociationLabel(ws, row.id, undefined, undefined, 'Deal a cargo')).toMatchObject({ name: 'Quien decide', inverse_name: 'Deal a cargo' });
    expect(await renameAssociationLabel(ws, row.id, undefined, undefined, '')).toMatchObject({ inverse_name: '' });
    const err = await renameAssociationLabel(ws, row.id, undefined, undefined, 'x'.repeat(61)).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CrmRefError);
    expect((await listAssociationLabels(ws, 'deal_contact')).map((l) => [l.name, l.inverse_name])).toEqual([
      ['Quien decide', ''],
      ['Firmante', ''],
    ]);
  });

  it('la API recibe inverseName al crear y al renombrar, con los mismos permisos', async () => {
    const w = await workspaceWithMember('paired-labels-route');
    session.user = asOwner(w.owner);
    const created = await labelsRoute.POST(json('POST', { pair: 'contact_company', name: 'Jefe de', inverseName: 'Reporta a' }));
    expect(created.status).toBe(201);
    const label = (await created.json()) as { id: string; inverse_name: string };
    expect(label.inverse_name).toBe('Reporta a');

    // Un member no lo cambia; otro workspace no lo encuentra.
    session.user = asMember(w.owner, w.member);
    expect((await labelsRoute.PATCH(json('PATCH', { id: label.id, inverseName: 'Otro' }))).status).toBe(403);
    session.user = asOwner(w.stranger);
    expect((await labelsRoute.PATCH(json('PATCH', { id: label.id, inverseName: 'Otro' }))).status).toBe(404);

    session.user = asOwner(w.owner);
    // Sin nombre ni inverso no hay nada que cambiar.
    expect((await labelsRoute.PATCH(json('PATCH', { id: label.id }))).status).toBe(400);
    const renamed = await labelsRoute.PATCH(json('PATCH', { id: label.id, inverseName: 'Trabaja para' }));
    expect(renamed.status).toBe(200);
    expect(await renamed.json()).toMatchObject({ name: 'Jefe de', inverse_name: 'Trabaja para' });
  });

  it('entre dos registros del mismo objeto, cada punta sabe si el vínculo sale de ella', async () => {
    const ws = (await makeUser('paired-labels-records')).id;
    const made = await createObject(ws, { singular: 'Employee', plural: 'Employees' });
    if (!made.ok) throw new Error('limit');
    const boss = await createRecord(ws, made.object.id, { name: 'Boss' });
    const report = await createRecord(ws, made.object.id, { name: 'Report' });
    await linkRecord(ws, boss.id, 'record', report.id);
    const label = await createAssociationLabel(ws, objectLabelPair(made.object.id), 'Jefe de', undefined, 'Reporta a');

    const fromBoss = await recordsLinkedTo(ws, 'record', boss.id);
    const fromReport = await recordsLinkedTo(ws, 'record', report.id);
    expect(fromBoss.map((r) => [r.id, r.outgoing])).toEqual([[report.id, true]]);
    expect(fromReport.map((r) => [r.id, r.outgoing])).toEqual([[boss.id, false]]);

    // Cada punta ve el nombre que le toca.
    const nameFrom = (outgoing: boolean) =>
      assocLabelOptions(objectLabelPair(made.object.id), [label], () => '', objectLabelSide(made.object.id, made.object.id, made.object.id, outgoing)).find(
        (o) => o.value === customLabelValue(label.id),
      )?.label;
    expect(nameFrom(true)).toBe('Jefe de');
    expect(nameFrom(false)).toBe('Reporta a');
  });
});
