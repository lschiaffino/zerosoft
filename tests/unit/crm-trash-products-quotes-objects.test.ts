/**
 * CRM: productos, cotizaciones y registros de objetos propios van a la
 * papelera (como en HubSpot) y se restauran con lo que su borrado se llevó:
 * el producto vuelve a los line items que lo usaban, la cotización con sus
 * datos y el registro con sus vínculos y actividades. Borrar el objeto
 * descarta sus registros de la papelera. Otro workspace no los ve. Datos
 * inventados.
 */
import { describe, expect, it } from 'vitest';
import { createActivity, createContact, createDeal, createPipeline, createStage } from '@/lib/crm';
import { addLineItem, createProduct, createQuote, deleteProduct, deleteQuote, getProduct, getQuote, listLineItems } from '@/lib/crm-products';
import { createObject, createRecord, deleteObject, deleteRecord, getRecord, linkRecord } from '@/lib/crm-objects';
import { listTrash, restoreTrash } from '@/lib/crm-trash';
import { getDb } from '@/lib/db';
import { makeUser } from './helpers';

async function dealFor(userId: string) {
  const p = await createPipeline(userId, 'Sales');
  const s = (await createStage(userId, p.id, { name: 'New' })) as { id: string };
  const res = await createDeal(userId, { name: 'Renewal 2027', amount: 1000, pipelineId: p.id, stageId: s.id });
  if (!res.ok) throw new Error(res.reason);
  return res.deal;
}

describe('papelera del CRM: productos, cotizaciones y objetos propios', () => {
  it('un producto vuelve con su vínculo a los line items que lo usaban', async () => {
    const u = await makeUser('trash-prod');
    const deal = await dealFor(u.id);
    const product = await createProduct(u.id, { name: 'Pro plan', price: 50, sku: 'PRO-1' });
    await addLineItem(u.id, deal.id, { productId: product.id, quantity: 2 });

    expect(await deleteProduct(u.id, product.id, 'ana@trash.test')).toBe(true);
    expect(await getProduct(u.id, product.id)).toBeNull();
    expect((await listLineItems(u.id, deal.id))!.items[0].product_id).toBeNull();
    const [entry] = await listTrash(u.id, { entity: 'product' });
    expect(entry).toMatchObject({ entity: 'product', record_id: product.id, label: 'Pro plan', deleted_by: 'ana@trash.test' });

    expect(await restoreTrash(u.id, entry.id)).toEqual({ ok: true, entity: 'product', recordId: product.id });
    expect(await getProduct(u.id, product.id)).toMatchObject({ name: 'Pro plan', sku: 'PRO-1', price: 50 });
    expect((await listLineItems(u.id, deal.id))!.items[0].product_id).toBe(product.id);
  });

  it('una cotización vuelve con su número; si su deal ya no está, no se restaura', async () => {
    const u = await makeUser('trash-quote');
    const deal = await dealFor(u.id);
    await addLineItem(u.id, deal.id, { name: 'Setup', quantity: 1, unitPrice: 300 });
    const created = await createQuote(u.id, deal.id, { title: 'Annual proposal' });
    if (!created.ok) throw new Error(created.error);
    const quote = created.quote;

    expect(await deleteQuote(u.id, quote.id)).toBe(true);
    expect(await getQuote(u.id, quote.id)).toBeNull();
    const [entry] = await listTrash(u.id, { entity: 'quote' });
    expect(entry.label).toContain('Annual proposal');
    expect((await restoreTrash(u.id, entry.id)).ok).toBe(true);
    expect(await getQuote(u.id, quote.id)).toMatchObject({ title: 'Annual proposal', number: quote.number });

    // Sin el deal (borrado de verdad), la cotización no tiene dónde volver.
    await deleteQuote(u.id, quote.id);
    await getDb().prepare('DELETE FROM crm_deals WHERE id = ?').run(deal.id);
    const [again] = await listTrash(u.id, { entity: 'quote' });
    expect(await restoreTrash(u.id, again.id)).toEqual({ ok: false, reason: 'not_found' });
    expect(await getQuote(u.id, quote.id)).toBeNull();
  });

  it('un registro de objeto propio vuelve con sus vínculos y actividades; borrar el objeto lo descarta', async () => {
    const u = await makeUser('trash-obj');
    const made = await createObject(u.id, { singular: 'Vehicle', plural: 'Vehicles' });
    if (!made.ok) throw new Error(made.reason);
    const obj = made.object;
    const rec = await createRecord(u.id, obj.id, { name: 'Truck 12' });
    const c = await createContact(u.id, { firstName: 'Dora', email: 'dora@trash-obj.test' });
    expect(await linkRecord(u.id, rec.id, 'contact', c.id)).toBe(true);
    const note = await createActivity(u.id, { type: 'note', subject: 'Tyres changed', objectRecordId: rec.id });

    expect(await deleteRecord(u.id, rec.id, undefined, 'ana@trash.test')).toBe(true);
    expect(await getRecord(u.id, rec.id)).toBeNull();
    const acts = async () => (await getDb().prepare('SELECT id FROM crm_activities WHERE object_record_id = ?').all(rec.id)) as Array<{ id: string }>;
    expect(await acts()).toEqual([]);
    const [entry] = await listTrash(u.id, { entity: 'object_record' });
    expect(entry).toMatchObject({ record_id: rec.id, label: 'Truck 12' });

    // Otro workspace no la ve ni la restaura.
    const other = await makeUser('trash-obj-b');
    expect(await listTrash(other.id)).toEqual([]);
    expect(await restoreTrash(other.id, entry.id)).toEqual({ ok: false, reason: 'not_found' });

    expect(await restoreTrash(u.id, entry.id)).toEqual({ ok: true, entity: 'object_record', recordId: rec.id, objectSlug: obj.slug });
    expect(await getRecord(u.id, rec.id)).toMatchObject({ name: 'Truck 12', object_id: obj.id });
    expect((await acts()).map((a) => a.id)).toEqual([note.id]);
    const links = await getDb().prepare('SELECT entity_id FROM crm_object_links WHERE record_id = ?').all(rec.id);
    expect(links).toEqual([{ entity_id: c.id }]);

    await deleteRecord(u.id, rec.id);
    expect(await listTrash(u.id, { entity: 'object_record' })).toHaveLength(1);
    await deleteObject(u.id, obj.id);
    expect(await listTrash(u.id, { entity: 'object_record' })).toEqual([]);
  });
});
