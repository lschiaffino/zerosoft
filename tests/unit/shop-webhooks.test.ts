import { describe, expect, it } from 'vitest';
import { getDb } from '@/lib/db';
import { seal } from '@/lib/secret-box';
import { isRestrictedEvent, listDeliveries } from '@/lib/webhooks';
import { WEBHOOK_EVENTS } from '@/lib/webhooks-events';
import { createProduct, ensureStore, replaceShippingRates, updateStore } from '@/lib/shop';
import { createCheckoutOrder, fulfillOrder, getOrder, markPaidManually } from '@/lib/shop-orders';
import { savePayments } from '@/lib/shop-payments';
import type { ShopActor } from '@/lib/shop-schema';
import { makeUser } from './helpers';

const SHOP_EVENTS = ['shop.order.created', 'shop.order.paid', 'shop.order.fulfilled', 'shop.inventory.low'];

/** Webhook directo en la base: las entregas quedan registradas aunque la URL no responda. */
async function hook(ws: string, createdBy: string | null): Promise<string> {
  const id = crypto.randomUUID();
  await getDb()
    .prepare('INSERT INTO webhooks (id, user_id, url, events, secret, created_by) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, ws, 'https://127.0.0.1/hook', JSON.stringify(SHOP_EVENTS), seal('whsec_test'), createdBy);
  return id;
}

async function deliveries(hookId: string): Promise<Array<{ event: string; payload: { type: string; data: Record<string, any> } }>> {
  const rows = (await getDb().prepare('SELECT event, payload FROM webhook_deliveries WHERE webhook_id = ? ORDER BY created_at, rowid').all(hookId)) as Array<{ event: string; payload: string }>;
  return rows.map((r) => ({ event: r.event, payload: JSON.parse(r.payload) }));
}

describe('Shop: eventos en los webhooks salientes', () => {
  it('los cuatro eventos de Shop se pueden suscribir y su cuerpo es restringido', () => {
    for (const e of SHOP_EVENTS) {
      expect(WEBHOOK_EVENTS).toContain(e);
      expect(isRestrictedEvent(e)).toBe(true);
    }
  });

  it('pedido hecho, pagado y enviado llegan al webhook del owner con el pedido; no al de alguien sin Shop', async () => {
    const owner = await makeUser('shop-wh');
    const outsider = await makeUser('shop-wh-out');
    const actor: ShopActor = { ws: owner.id, person: owner.id, admin: true };
    await updateStore(actor, { published: true, currency: 'USD' });
    await savePayments(actor, { manual: { enabled: true, instructions: 'CBU 123' } });
    await replaceShippingRates(actor, [{ name: 'Flat', kind: 'flat', countries: [], priceCents: 500 }]);
    const p = await createProduct(actor, { title: 'Mate', status: 'active', variants: [{ options: [], priceCents: 2000, initialStock: 50, weightGrams: 300, sku: 'MATE-1' }] });
    const mine = await hook(owner.id, owner.id);
    const theirs = await hook(owner.id, outsider.id);

    const store = await ensureStore(owner.id);
    const res = await createCheckoutOrder(
      store,
      { email: 'ana@example.com', lines: [{ variantId: p.variants[0].id, quantity: 2 }], paymentMethod: 'manual', address: { name: 'Ana', line1: 'San Martín 1', city: 'Rosario', country: 'AR' } },
      { origin: 'http://localhost' },
    );
    await markPaidManually(actor, res.order.id);
    const order = await getOrder(actor.ws, res.order.id);
    await fulfillOrder(actor, res.order.id, { items: order!.items.map((i) => ({ itemId: i.id, quantity: i.quantity })), trackingNumber: 'T1', notify: false });

    const got = await deliveries(mine);
    expect(got.map((d) => d.event)).toEqual(['shop.order.created', 'shop.order.paid', 'shop.order.fulfilled']);
    expect(got[1].payload.type).toBe('shop.order.paid');
    expect(got[1].payload.data.order).toMatchObject({ id: res.order.id, email: 'ana@example.com', total: 45, items: [{ sku: 'MATE-1', quantity: 2 }] });
    expect(got[2].payload.data.order.tracking).toMatchObject({ number: 'T1' });
    expect(await deliveries(theirs)).toEqual([]);

    // Otra persona del workspace ve que hubo entregas, pero no el cuerpo con los datos del cliente.
    const seen = await listDeliveries(owner.id, mine, 50, outsider.id);
    expect(seen).toHaveLength(3);
    expect(seen!.every((d) => d.payloadHidden)).toBe(true);
  });
});
