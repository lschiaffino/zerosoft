/**
 * CRM: precio de un producto en otras monedas (como los precios por moneda de
 * HubSpot). Se limpian (códigos de 3 letras, sin la moneda principal, montos
 * redondeados), sobreviven a un cambio de moneda principal, y un line item en
 * un deal de esa moneda usa ese precio en vez de convertir. Datos inventados.
 */
import { describe, expect, it } from 'vitest';
import { createDeal, createPipeline, createStage } from '@/lib/crm';
import { setExchangeRate } from '@/lib/crm-currency';
import { productCreateSchema } from '@/lib/crm-schema';
import {
  addLineItem,
  cleanProductPrices,
  createProduct,
  getProduct,
  listProducts,
  listProductsForExport,
  productPriceIn,
  updateProduct,
} from '@/lib/crm-products';
import { makeUser } from './helpers';

async function dealIn(userId: string, currency: string) {
  const p = await createPipeline(userId, 'Sales');
  const s = await createStage(userId, p.id, { name: 'New' });
  const res = await createDeal(userId, { name: 'Deal', pipelineId: p.id, stageId: s!.id, currency });
  if (!res.ok) throw new Error(res.reason);
  return res.deal;
}

describe('precios por moneda: limpieza', () => {
  it('mayúsculas, sin la principal, sin inválidos, redondeados y en orden', () => {
    expect(cleanProductPrices({ eur: 90.456, USD: 100, brl: 500, XX: 3, JPY: 1234.6, GBP: -1, ARS: 'x' }, 'usd')).toEqual({
      BRL: 500,
      EUR: 90.46,
      JPY: 1235,
    });
    expect(cleanProductPrices(null, 'USD')).toEqual({});
    expect(cleanProductPrices([1, 2], 'USD')).toEqual({});
  });

  it('el schema acepta códigos de 3 letras y rechaza el resto', () => {
    expect(productCreateSchema.safeParse({ name: 'P', prices: { EUR: 90 } }).success).toBe(true);
    expect(productCreateSchema.safeParse({ name: 'P', prices: { EURO: 90 } }).success).toBe(false);
    expect(productCreateSchema.safeParse({ name: 'P', prices: { EUR: -1 } }).success).toBe(false);
  });

  it('productPriceIn: la principal, la cargada o null', () => {
    const p = { price: 100, currency: 'USD', prices: { EUR: 90 } };
    expect(productPriceIn(p, 'usd')).toBe(100);
    expect(productPriceIn(p, 'EUR')).toBe(90);
    expect(productPriceIn(p, 'BRL')).toBeNull();
  });
});

describe('precios por moneda: producto y line items', () => {
  it('se guardan, se leen en la lista y el export, y se reemplazan', async () => {
    const u = await makeUser('pp');
    const p = await createProduct(u.id, { name: 'Pro', price: 100, currency: 'USD', prices: { eur: 90, USD: 1 } });
    expect(p.prices).toEqual({ EUR: 90 });
    expect((await listProducts(u.id)).rows.find((r) => r.id === p.id)?.prices).toEqual({ EUR: 90 });
    expect((await listProductsForExport(u.id)).find((r) => r.id === p.id)?.prices).toEqual({ EUR: 90 });
    const updated = await updateProduct(u.id, p.id, { prices: { BRL: 500 } });
    expect(updated?.prices).toEqual({ BRL: 500 });
    // Otros cambios no tocan los precios.
    expect((await updateProduct(u.id, p.id, { name: 'Pro 2' }))?.prices).toEqual({ BRL: 500 });
  });

  it('si la moneda principal pasa a ser una de las extra, esa extra se descarta', async () => {
    const u = await makeUser('pp');
    const p = await createProduct(u.id, { name: 'Pro', price: 100, currency: 'USD', prices: { EUR: 90, BRL: 500 } });
    const updated = await updateProduct(u.id, p.id, { currency: 'EUR', price: 92 });
    expect(updated?.currency).toBe('EUR');
    expect(updated?.prices).toEqual({ BRL: 500 });
    expect((await getProduct(u.id, p.id))?.prices).toEqual({ BRL: 500 });
  });

  it('un line item en un deal de esa moneda usa el precio cargado; sin él, convierte', async () => {
    const u = await makeUser('pp');
    await setExchangeRate(u.id, 'EUR', 1.25);
    await setExchangeRate(u.id, 'BRL', 0.2);
    const p = await createProduct(u.id, { name: 'Pro', price: 100, currency: 'USD', prices: { EUR: 70 } });

    const eurDeal = await dealIn(u.id, 'EUR');
    const eurLine = await addLineItem(u.id, eurDeal.id, { productId: p.id, quantity: 2 });
    expect(eurLine.unit_price).toBe(70);

    const brlDeal = await dealIn(u.id, 'BRL');
    const brlLine = await addLineItem(u.id, brlDeal.id, { productId: p.id });
    expect(brlLine.unit_price).toBe(500); // 100 USD convertidos

    // Un precio escrito a mano sigue ganando.
    const manual = await addLineItem(u.id, eurDeal.id, { productId: p.id, unitPrice: 65 });
    expect(manual.unit_price).toBe(65);
  });
});
