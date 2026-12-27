import { beforeAll, describe, expect, it } from 'vitest';
import { getDb, upsertUser } from '@/lib/db';
import { computeTotals, isPostalPattern, normalizeRegion, postalMatches, shippingOptions, zoneMatches, type ShippingRate } from '@/lib/shop-money';
import { createProduct, ensureStore, listShippingRates, replaceShippingRates, updateStore } from '@/lib/shop';
import { createCheckoutOrder, priceCart } from '@/lib/shop-orders';
import { savePayments } from '@/lib/shop-payments';
import type { ShopActor } from '@/lib/shop-schema';

const rate = (id: string, priceCents: number, extra: Partial<ShippingRate> = {}): ShippingRate => ({
  id,
  name: id,
  kind: 'flat',
  countries: ['AR'],
  priceCents,
  minWeightG: null,
  maxWeightG: null,
  freeOverCents: null,
  ...extra,
});

describe('códigos postales', () => {
  it('rango: compara los primeros dígitos, con CPA argentino, CEP y ZIP+4', () => {
    expect(postalMatches('1000-1499', '1425')).toBe(true);
    expect(postalMatches('1000-1499', 'C1425ABC')).toBe(true);
    expect(postalMatches('1000-1499', '1500')).toBe(false);
    expect(postalMatches('01000-05999', '01310-100')).toBe(true);
    expect(postalMatches('01000-05999', '22041-001')).toBe(false);
    expect(postalMatches('10000-14999', '10001-1234')).toBe(true);
    expect(postalMatches('1000-1499', '14')).toBe(false);
  });

  it('prefijo: con o sin asterisco, letras y números', () => {
    expect(postalMatches('C14', 'c1425abc')).toBe(true);
    expect(postalMatches('B1*', 'B1636XAA')).toBe(true);
    expect(postalMatches('14', 'C1425ABC')).toBe(true);
    expect(postalMatches('B1', 'C1425ABC')).toBe(false);
    expect(postalMatches('', '1425')).toBe(false);
    expect(postalMatches('14', '')).toBe(false);
  });

  it('valida patrones: rango al revés o de distinto largo no es un rango', () => {
    expect(isPostalPattern('1000-1499')).toBe(true);
    expect(isPostalPattern('B1*')).toBe(true);
    expect(isPostalPattern('1499-1000')).toBe(false);
    expect(isPostalPattern('**')).toBe(false);
    expect(isPostalPattern('01310-100')).toBe(true);
  });
});

describe('provincias', () => {
  it('sin acentos, mayúsculas ni puntos', () => {
    expect(normalizeRegion('  Córdoba ')).toBe('cordoba');
    expect(normalizeRegion('Bs. As.')).toBe('bs as');
    expect(zoneMatches({ regions: ['Córdoba'] }, { country: 'AR', region: 'CORDOBA' })).toBe(true);
    expect(zoneMatches({ regions: ['Córdoba'] }, { country: 'AR', region: 'Santa Fe' })).toBe(false);
    expect(zoneMatches({ regions: ['Córdoba'], postalCodes: ['5000-5999'] }, { country: 'AR', region: '', postalCode: 'X5000' })).toBe(true);
  });
});

describe('tarifas por zona', () => {
  const general = rate('general', 3000);
  const caba = rate('caba', 1000, { postalCodes: ['C', '1000-1499'] });
  const sur = rate('sur', 6000, { regions: ['Tierra del Fuego', 'Santa Cruz'] });
  const pickup = rate('local', 0, { kind: 'pickup', note: 'Calle 1' });
  const all = [general, caba, sur, pickup];
  const ids = (address: Parameters<typeof shippingOptions>[1]) => shippingOptions(all, address, 0, 0).map((o) => o.id);

  it('fuera de toda zona: la tarifa del país y el retiro', () => {
    expect(ids({ country: 'AR', region: 'Mendoza', postalCode: '5500' })).toEqual(['local', 'general']);
    expect(ids({ country: 'AR' })).toEqual(['local', 'general']);
  });

  it('dentro de una zona: la de la zona reemplaza a la del país, aunque sea más cara', () => {
    expect(ids({ country: 'AR', postalCode: 'C1425ABC' })).toEqual(['local', 'caba']);
    expect(ids({ country: 'AR', region: 'tierra del fuego' })).toEqual(['local', 'sur']);
  });

  it('en dos zonas a la vez: se ofrecen las dos', () => {
    expect(ids({ country: 'AR', region: 'Santa Cruz', postalCode: '1200' })).toEqual(['local', 'caba', 'sur']);
  });

  it('la zona también respeta el país', () => {
    expect(ids({ country: 'UY', postalCode: '11000' })).toEqual(['local']);
  });

  it('un país con solo tarifas por zona: fuera de ellas no hay envío', () => {
    const totals = computeTotals({ lines: [{ unitCents: 1000, quantity: 1, weightGrams: 0 }], shippingRates: [caba], address: { country: 'AR', region: 'Salta' }, taxRates: [] });
    expect(totals.shipping).toBeNull();
    expect(totals.shippingOptions).toEqual([]);
  });

  it('la tarifa elegida que deja de aplicar al cambiar la dirección se reemplaza por la de la zona', () => {
    const totals = computeTotals({ lines: [{ unitCents: 1000, quantity: 1, weightGrams: 0 }], shippingRates: all, shippingRateId: 'general', address: { country: 'AR', region: 'Santa Cruz' }, taxRates: [] });
    expect(totals.shipping?.id).toBe('sur');
    expect(totals.shippingCents).toBe(6000);
  });
});

describe('Shop: tarifas por zona guardadas y en el checkout', () => {
  let actor: ShopActor;
  let variantId: string;

  beforeAll(async () => {
    await getDb().prepare('SELECT 1').get();
    const u = await upsertUser({ email: `zones-${Math.random().toString(36).slice(2, 10)}@example.com`, name: 'Zones', image: null });
    actor = { ws: u.id, person: u.id, admin: true };
    await updateStore(actor, { published: true, currency: 'USD' });
    await savePayments(actor, { manual: { enabled: true, instructions: 'CBU 123' } });
    const p = await createProduct(actor, { title: 'Mate', status: 'active', variants: [{ options: [], priceCents: 2000, initialStock: 5, weightGrams: 300 }] });
    variantId = p.variants[0].id;
  });

  it('guarda provincias y códigos sin repetidos; el retiro queda sin zona', async () => {
    const saved = await replaceShippingRates(actor, [
      { name: 'Todo el país', kind: 'flat', countries: ['AR'], priceCents: 3000 },
      { name: 'Patagonia', kind: 'flat', countries: ['AR'], priceCents: 6000, regions: ['Santa Cruz', 'santa cruz', 'Chubut'], postalCodes: ['9000-9499', '9000-9499'] },
      { name: 'Local', kind: 'pickup', countries: ['AR'], priceCents: 0, note: 'Calle 1', regions: ['Chubut'], postalCodes: ['9'] },
    ]);
    expect(saved[1]).toMatchObject({ regions: ['Santa Cruz', 'Chubut'], postalCodes: ['9000-9499'] });
    expect(saved[2]).toMatchObject({ regions: [], postalCodes: [] });
    expect((await listShippingRates(actor.ws))[0]).toMatchObject({ regions: [], postalCodes: [] });
  });

  it('rechaza un rango mal escrito sin tocar las tarifas guardadas', async () => {
    await expect(replaceShippingRates(actor, [{ name: 'X', kind: 'flat', countries: [], priceCents: 1, postalCodes: ['9499-9000'] }])).rejects.toMatchObject({ code: 'invalid_input' });
    expect(await listShippingRates(actor.ws)).toHaveLength(3);
  });

  it('el carrito y el pedido cobran la tarifa de la zona del código postal', async () => {
    const store = await ensureStore(actor.ws);
    const inside = await priceCart(store, { lines: [{ variantId, quantity: 1 }], address: { country: 'AR', postalCode: 'U9120' } });
    expect(inside.totals.shippingOptions.map((o) => o.name)).toEqual(['Local', 'Patagonia']);
    expect(inside.totals.shippingCents).toBe(6000);
    const outside = await priceCart(store, { lines: [{ variantId, quantity: 1 }], address: { country: 'AR', postalCode: '5000' } });
    expect(outside.totals.shippingCents).toBe(3000);
    // Aunque el navegador mande la tarifa general, el servidor cobra la de la zona.
    const general = outside.totals.shippingOptions.find((o) => o.name === 'Todo el país')!.id;
    const res = await createCheckoutOrder(
      store,
      { email: 'ana@example.com', lines: [{ variantId, quantity: 1 }], paymentMethod: 'manual', shippingRateId: general, address: { name: 'Ana', line1: 'San Martín 1', city: 'Río Gallegos', region: 'Santa Cruz', postalCode: 'Z9400', country: 'AR' } },
      { origin: 'http://localhost' },
    );
    expect(res.order).toMatchObject({ shippingCents: 6000 });
  });
});
