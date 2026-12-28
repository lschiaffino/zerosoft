/**
 * Borrar un objeto propio se lleva su juego de etiquetas de asociación y los
 * vínculos de otros registros con los suyos; la papelera de registros sigue
 * restaurando bien (sin etiquetas ni vínculos que ya no existen).
 */
import { describe, expect, it } from 'vitest';
import { createContact, deleteContact } from '@/lib/crm';
import { createObject, createRecord, deleteObject, deleteRecord, linkRecord, recordLinks, setRecordLinkLabels } from '@/lib/crm-objects';
import { createAssociationLabel, customLabelValue, deleteAssociationLabel, listAssociationLabels, objectLabelPair } from '@/lib/crm-assoc-labels';
import { listTrash, purgeTrash, restoreTrash } from '@/lib/crm-trash';
import migration from '@/lib/schema/migration-files/20261228_0110_crm_object_orphan_labels';
import { getClient, getDb } from '@/lib/db';
import { makeUser } from './helpers';

async function setup(tag: string) {
  const u = await makeUser(tag);
  const vehicles = await createObject(u.id, { singular: 'Vehicle', plural: 'Vehicles' });
  const parts = await createObject(u.id, { singular: 'Part', plural: 'Parts' });
  if (!vehicles.ok || !parts.ok) throw new Error('object');
  const car = await createRecord(u.id, vehicles.object.id, { name: 'Car', ownerId: u.id });
  const wheel = await createRecord(u.id, parts.object.id, { name: 'Wheel', ownerId: u.id });
  const driverLabel = await createAssociationLabel(u.id, objectLabelPair(vehicles.object.id), 'Driver');
  const spareLabel = await createAssociationLabel(u.id, objectLabelPair(parts.object.id), 'Spare');
  return { u, vehicles: vehicles.object, parts: parts.object, car, wheel, driverLabel, spareLabel };
}

const linksTo = async (entityId: string) =>
  (await getDb().prepare('SELECT record_id, labels FROM crm_object_links WHERE entity_id = ?').all(entityId)) as Array<{
    record_id: string;
    labels: string;
  }>;

describe('etiquetas huérfanas de objetos propios', () => {
  it('borrar el objeto borra su juego de etiquetas y los vínculos de otros registros con los suyos', async () => {
    const s = await setup('orph-del');
    // El vínculo se guarda del lado de la pieza (Parts → Vehicles) con etiquetas de los dos objetos.
    await linkRecord(s.u.id, s.wheel.id, 'record', s.car.id);
    await setRecordLinkLabels(s.u.id, s.wheel.id, 'record', s.car.id, [customLabelValue(s.driverLabel.id), customLabelValue(s.spareLabel.id)]);
    expect(await linksTo(s.car.id)).toHaveLength(1);

    expect(await deleteObject(s.u.id, s.vehicles.id)).toBe(true);
    expect(await listAssociationLabels(s.u.id, objectLabelPair(s.vehicles.id))).toEqual([]);
    // Las del otro objeto siguen.
    expect((await listAssociationLabels(s.u.id, objectLabelPair(s.parts.id))).map((l) => l.id)).toEqual([s.spareLabel.id]);
    expect(await linksTo(s.car.id)).toEqual([]);
    expect((await recordLinks(s.u.id, s.wheel.id)).records).toEqual([]);
  });

  it('un registro en la papelera vuelve con sus vínculos aunque se haya borrado otro objeto, sin lo que ya no existe', async () => {
    const s = await setup('orph-restore');
    const contact = await createContact(s.u.id, { email: 'orph-restore@example.com', firstName: 'Ana' });
    // Del lado de la pieza: con el auto (etiquetas de los dos objetos) y con un contacto.
    await linkRecord(s.u.id, s.wheel.id, 'record', s.car.id);
    await linkRecord(s.u.id, s.wheel.id, 'contact', contact.id);
    await setRecordLinkLabels(s.u.id, s.wheel.id, 'record', s.car.id, [customLabelValue(s.driverLabel.id), customLabelValue(s.spareLabel.id)]);
    const extra = await createAssociationLabel(s.u.id, objectLabelPair(s.parts.id), 'Installed');
    await setRecordLinkLabels(s.u.id, s.wheel.id, 'contact', contact.id, [customLabelValue(s.spareLabel.id), customLabelValue(extra.id)]);

    expect(await deleteRecord(s.u.id, s.wheel.id)).toBe(true);
    // Mientras está en la papelera se borran el objeto Vehicles y una etiqueta de Parts.
    expect(await deleteObject(s.u.id, s.vehicles.id)).toBe(true);
    expect(await deleteAssociationLabel(s.u.id, extra.id)).toBe(true);

    const [entry] = await listTrash(s.u.id, { entity: 'object_record' });
    expect((await restoreTrash(s.u.id, entry.id)).ok).toBe(true);
    const links = (await getDb().prepare('SELECT entity, entity_id, labels FROM crm_object_links WHERE record_id = ?').all(s.wheel.id)) as Array<{
      entity: string;
      entity_id: string;
      labels: string;
    }>;
    // El vínculo con el auto borrado no vuelve; el del contacto vuelve sin la etiqueta borrada.
    expect(links).toEqual([{ entity: 'contact', entity_id: contact.id, labels: JSON.stringify([customLabelValue(s.spareLabel.id)]) }]);
  });

  it('un vínculo con algo que está en la papelera se conserva al restaurar y se va al purgarlo', async () => {
    const s = await setup('orph-wait');
    const contact = await createContact(s.u.id, { email: 'orph-wait@example.com', firstName: 'Bea' });
    await linkRecord(s.u.id, s.wheel.id, 'record', s.car.id);
    await linkRecord(s.u.id, s.car.id, 'contact', contact.id);

    // El contacto y el auto a la papelera: el vínculo pieza → auto espera.
    expect(await deleteContact(s.u.id, contact.id)).toBeTruthy();
    expect(await deleteRecord(s.u.id, s.car.id)).toBe(true);
    expect(await linksTo(s.car.id)).toHaveLength(1);

    // La pieza va y vuelve de la papelera: su vínculo con el auto (en la papelera) se conserva.
    expect(await deleteRecord(s.u.id, s.wheel.id)).toBe(true);
    const wheelEntry = (await listTrash(s.u.id, { entity: 'object_record' })).find((e) => e.record_id === s.wheel.id)!;
    expect((await restoreTrash(s.u.id, wheelEntry.id)).ok).toBe(true);
    expect(await linksTo(s.car.id)).toHaveLength(1);

    // El auto vuelve con su vínculo con el contacto (todavía en la papelera).
    const carEntry = (await listTrash(s.u.id, { entity: 'object_record' })).find((e) => e.record_id === s.car.id)!;
    expect((await restoreTrash(s.u.id, carEntry.id)).ok).toBe(true);
    expect((await recordLinks(s.u.id, s.wheel.id)).records.map((r) => r.id)).toEqual([s.car.id]);
    expect(await linksTo(contact.id)).toHaveLength(1);

    // Purgar el contacto se lleva el vínculo que lo esperaba.
    const contactEntry = (await listTrash(s.u.id, { entity: 'contact' })).find((e) => e.record_id === contact.id)!;
    expect(await purgeTrash(s.u.id, [contactEntry.id])).toBe(1);
    expect(await linksTo(contact.id)).toEqual([]);
  });

  it('la migración limpia etiquetas y vínculos huérfanos de antes, sin tocar lo que está en la papelera', async () => {
    const s = await setup('orph-mig');
    const ghost = await createRecord(s.u.id, s.parts.id, { name: 'Bolt', ownerId: s.u.id });
    await linkRecord(s.u.id, s.wheel.id, 'record', s.car.id);
    await linkRecord(s.u.id, s.wheel.id, 'record', ghost.id);
    // Como antes de este cambio: el objeto se borraba solo, sin sus etiquetas ni los vínculos que lo nombraban.
    await getDb().prepare('DELETE FROM crm_objects WHERE id = ?').run(s.vehicles.id);
    expect(await listAssociationLabels(s.u.id, objectLabelPair(s.vehicles.id))).toHaveLength(1);
    expect(await linksTo(s.car.id)).toHaveLength(1);
    // El otro registro está en la papelera: su vínculo se queda.
    expect(await deleteRecord(s.u.id, ghost.id)).toBe(true);

    const run = () => migration.up(getClient());
    await run();
    await run();
    expect(await listAssociationLabels(s.u.id, objectLabelPair(s.vehicles.id))).toEqual([]);
    expect(await listAssociationLabels(s.u.id, objectLabelPair(s.parts.id))).toHaveLength(1);
    expect(await linksTo(s.car.id)).toEqual([]);
    expect(await linksTo(ghost.id)).toHaveLength(1);
  });
});
