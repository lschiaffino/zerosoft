import { describe, expect, it } from 'vitest';
import { getDb } from '@/lib/db';
import { createCustomField, createPipeline, createStage } from '@/lib/crm';
import { updateCrmSettings } from '@/lib/crm-currency';
import { importCompanies, importDeals, parseAmount } from '@/lib/crm-import';
import { makeUser } from './helpers';

/**
 * Import de CSV: en las monedas que se escriben con punto de miles (ARS, BRL,
 * EUR…), "1.500" es mil quinientos, no uno con cincuenta. En el resto, y sin
 * moneda, sigue siendo un decimal.
 */
describe('parseAmount con la moneda', () => {
  it('punto de miles en monedas con coma decimal', () => {
    expect(parseAmount('1.500', 'ARS')).toBe(1500);
    expect(parseAmount('R$ 12.345', 'BRL')).toBe(12345);
    expect(parseAmount('-1.500', 'eur')).toBe(-1500);
    expect(parseAmount('1.234.567', 'ARS')).toBe(1234567);
    expect(parseAmount('1.234,50', 'ARS')).toBe(1234.5);
  });

  it('decimales que siguen siendo decimales', () => {
    // Uno o dos decimales: sin ambigüedad.
    expect(parseAmount('1500.5', 'ARS')).toBe(1500.5);
    expect(parseAmount('12.50', 'BRL')).toBe(12.5);
    // Cero adelante o más de tres dígitos antes del punto: no es un separador de miles.
    expect(parseAmount('0.500', 'ARS')).toBe(0.5);
    expect(parseAmount('1500.000', 'ARS')).toBe(1500);
    // Monedas con punto decimal y sin moneda: igual que antes.
    expect(parseAmount('1.500', 'USD')).toBe(1.5);
    expect(parseAmount('1.500')).toBe(1.5);
    expect(parseAmount(1.5, 'ARS')).toBe(1.5);
  });
});

async function pipeline(userId: string) {
  const p = await createPipeline(userId, 'Ventas');
  await createStage(userId, p.id, { name: 'Nuevo' });
  return p;
}

describe('Import de CSV con montos con punto de miles', () => {
  it('deal: usa la moneda de la fila o, sin ella, la base del workspace', async () => {
    const u = await makeUser('impamt');
    await pipeline(u.id);
    await updateCrmSettings(u.id, { baseCurrency: 'ARS' });
    await createCustomField(u.id, { entity: 'deals', name: 'setup_fee', label: 'Setup fee', type: 'currency' });
    await createCustomField(u.id, { entity: 'deals', name: 'weight', label: 'Weight', type: 'number' });

    const res = await importDeals(
      u.id,
      [
        { name: 'Base ARS', amount: '1.500', custom: { setup_fee: '2.000', weight: '1.500' } },
        { name: 'Fila BRL', amount: 'R$ 3.200', currency: 'BRL' },
        { name: 'Fila USD', amount: '1.500', currency: 'USD' },
      ],
      'skip',
    );
    expect(res.errors).toEqual([]);
    expect(res.created).toBe(3);

    const rows = (await getDb()
      .prepare('SELECT name, amount, currency, custom FROM crm_deals WHERE user_id = ? ORDER BY name')
      .all(u.id)) as Array<{ name: string; amount: number; currency: string; custom: string }>;
    const by = new Map(rows.map((r) => [r.name, r]));
    expect(by.get('Base ARS')?.amount).toBe(1500);
    // Un campo de moneda sigue la moneda base; un número suelto no se toca.
    expect(JSON.parse(by.get('Base ARS')!.custom)).toMatchObject({ setup_fee: 2000, weight: 1.5 });
    expect(by.get('Fila BRL')?.amount).toBe(3200);
    expect(by.get('Fila USD')?.amount).toBe(1.5);
  });

  it('empresa: la facturación anual sigue la moneda base', async () => {
    const u = await makeUser('impamtco');
    await updateCrmSettings(u.id, { baseCurrency: 'BRL' });
    const res = await importCompanies(u.id, [{ name: 'Acme Ltda', domain: 'acme-impamt.example', annualRevenue: '250.000' }], 'skip');
    expect(res.errors).toEqual([]);
    const row = (await getDb().prepare('SELECT annual_revenue FROM crm_companies WHERE user_id = ?').get(u.id)) as {
      annual_revenue: number;
    };
    expect(row.annual_revenue).toBe(250000);
  });
});
