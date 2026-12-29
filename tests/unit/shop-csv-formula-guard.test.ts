import { describe, expect, it } from 'vitest';
import { exportShopifyCsv, parseProductCsv, type ExportProduct } from '@/lib/shop-csv';

// La exportación antepone ' a las celdas que empiezan con = + - @ (para que
// una planilla no las lea como fórmula). Al volver a subir ese mismo CSV, el
// apóstrofo no tiene que quedar pegado al título, el SKU o las etiquetas.
const product: ExportProduct = {
  handle: 'plus-pack',
  title: '+1 Pack',
  description: '- Algodón 100%\n- Talle único',
  vendor: '@studio',
  productType: '-',
  tags: ['-sale', 'nuevo'],
  status: 'active',
  options: [{ name: 'Lentes', values: ['+1.5', '-2'] }],
  images: [],
  seoTitle: '=Pack',
  seoDescription: '',
  requiresShipping: true,
  variants: [
    { options: ['+1.5'], sku: '-PK-15', barcode: '', priceCents: 1000, compareAtCents: null, weightGrams: 0, trackInventory: false, stock: 0 },
    { options: ['-2'], sku: '+PK-2', barcode: '', priceCents: 1000, compareAtCents: null, weightGrams: 0, trackInventory: false, stock: 0 },
  ],
};

describe('shop CSV: export → import keeps values that start with = + - @', () => {
  it('drops the formula-guard apostrophe on the way back', () => {
    const csv = exportShopifyCsv([product], (u) => u);
    expect(csv).toContain("'+1 Pack");
    const back = parseProductCsv(csv)!.products[0];
    expect(back.title).toBe('+1 Pack');
    expect(back.vendor).toBe('@studio');
    expect(back.productType).toBe('-');
    expect(back.tags).toEqual(['-sale', 'nuevo']);
    expect(back.seoTitle).toBe('=Pack');
    expect(back.seoDescription.startsWith('- Algodón')).toBe(true);
    expect(back.variants.map((v) => v.sku)).toEqual(['-PK-15', '+PK-2']);
    expect(back.variants.map((v) => v.options[0])).toEqual(['+1.5', '-2']);
  });

  it('keeps an apostrophe that is part of the text', () => {
    const csv = "Handle,Title,Variant Price\nrock,'n roll,10\nit-s,It's,10\n";
    const r = parseProductCsv(csv)!;
    expect(r.products.map((p) => p.title)).toEqual(["'n roll", "It's"]);
  });
});
