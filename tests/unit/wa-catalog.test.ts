import { mkdtemp, realpath, rm } from 'fs/promises';
import os from 'os';
import path from 'path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

/**
 * Catálogo de productos de Lines e Inbox (lib/wa-catalog.ts), como el de WhatsApp Business: nombre, precio,
 * descripción, link y foto; en Lines uno por workspace, en Inbox el de cada persona.
 */

vi.mock('@/lib/session', () => ({
  getCurrentUser: async () => null,
  realUserId: (u: { id: string; actingUser?: { id: string } }) => u.actingUser?.id ?? u.id,
  userCanUseApp: () => true,
}));

const cat = await import('@/lib/wa-catalog');
const { catalogCaption, catalogMatches } = await import('@/components/groups/wa/catalog-client');
const { getDb } = await import('@/lib/db');
const { makeUser } = await import('./helpers');

const photo = (name = 'shoe.png', size = 64) => new File([new Uint8Array(size).fill(7)], name, { type: 'image/png' });

async function storedUrl(id: string): Promise<string> {
  const r = (await getDb().prepare('SELECT media_url FROM wa_catalog_products WHERE id = ?').get(id)) as { media_url: string } | undefined;
  return r?.media_url ?? '';
}

describe('Catálogo de productos', () => {
  let tmp: string;
  const prev = { dir: process.env.UPLOADS_DIR, blob: process.env.BLOB_READ_WRITE_TOKEN, vercel: process.env.VERCEL };

  beforeAll(async () => {
    tmp = await realpath(await mkdtemp(path.join(os.tmpdir(), 'zs-catalog-')));
    process.env.UPLOADS_DIR = tmp;
    delete process.env.BLOB_READ_WRITE_TOKEN;
    delete process.env.FILES_BLOB_READ_WRITE_TOKEN;
    delete process.env.BLOB_PRIVATE_READ_WRITE_TOKEN;
    delete process.env.VERCEL;
  });
  afterAll(async () => {
    for (const [k, v] of [['UPLOADS_DIR', prev.dir], ['BLOB_READ_WRITE_TOKEN', prev.blob], ['VERCEL', prev.vercel]] as const) {
      if (v === undefined) delete process.env[k];
      else (process.env as Record<string, string | undefined>)[k] = v;
    }
    await rm(tmp, { recursive: true, force: true });
  });

  it('limpia lo escrito: nombre obligatorio, espacios, link con esquema y solo http(s)', () => {
    expect(() => cat.cleanCatalogInput({ name: '   ' })).toThrow('invalid_input');
    expect(cat.cleanCatalogInput({ name: '  Running   shoe ', price: ' $ 25 ', link: 'shop.example.com/shoe' })).toEqual({
      name: 'Running shoe',
      price: '$ 25',
      description: '',
      link: 'https://shop.example.com/shoe',
    });
    expect(() => cat.cleanLink('javascript:alert(1)')).toThrow('invalid_url');
    expect(() => cat.cleanLink('localhost')).toThrow('invalid_url');
    expect(cat.cleanLink('')).toBe('');
    expect(cat.cleanCatalogInput({ name: 'x'.repeat(500) }).name).toHaveLength(cat.CATALOG_LIMITS.name);
    // Un multipart trae los saltos de línea como \r\n: se guardan como \n.
    expect(cat.cleanCatalogInput({ name: 'Lamp', description: 'Warm\r\nlight\rLED' }).description).toBe('Warm\nlight\nLED');
  });

  it('el pie: el nombre en negrita y después precio, descripción y link, sin renglones vacíos', () => {
    expect(catalogCaption({ name: 'Shoe', price: '$ 25', description: 'Red, size 42', link: 'https://shop.example.com/shoe' })).toBe(
      '*Shoe*\n$ 25\nRed, size 42\nhttps://shop.example.com/shoe',
    );
    expect(catalogCaption({ name: 'Shoe', price: '', description: '', link: '' })).toBe('*Shoe*');
  });

  it('la búsqueda pide todas las palabras en el nombre, el precio o la descripción', () => {
    const p = { id: '1', name: 'Running shoe', price: '$ 25', description: 'Red leather', link: '' };
    expect(catalogMatches(p, '')).toBe(true);
    expect(catalogMatches(p, 'shoe red')).toBe(true);
    expect(catalogMatches(p, 'SHOE 25')).toBe(true);
    expect(catalogMatches(p, 'shoe blue')).toBe(false);
  });

  it('Lines: crear, editar, ordenar por nombre y borrar; otro workspace no lo ve ni lo toca', async () => {
    const ws = (await makeUser('Catalog Lines')).id;
    const other = (await makeUser('Catalog Other')).id;
    const s = { app: 'groups' as const, owner: ws, ws };
    const b = await cat.createProduct(s, { name: 'Boots', price: '$ 90' });
    const a = await cat.createProduct(s, { name: 'apron', description: 'Cotton' });
    expect((await cat.listCatalog(s)).map((p) => p.name)).toEqual(['apron', 'Boots']);
    const edited = await cat.updateProduct(s, b.id, { name: 'Boots', price: '$ 80', link: 'example.com/boots' });
    expect(edited).toMatchObject({ price: '$ 80', link: 'https://example.com/boots' });

    const o = { app: 'groups' as const, owner: other, ws: other };
    expect(await cat.listCatalog(o)).toEqual([]);
    await expect(cat.updateProduct(o, b.id, { name: 'Hijacked' })).rejects.toMatchObject({ code: 'not_found' });
    expect(await cat.deleteProduct(o, b.id)).toBe(false);
    expect(await cat.productPhotoUrl(o, b.id)).toBeNull();

    expect(await cat.deleteProduct(s, a.id)).toBe(true);
    expect((await cat.listCatalog(s)).map((p) => p.id)).toEqual([b.id]);
  });

  it('Inbox: el catálogo es de la persona, aparte del de Lines del mismo workspace', async () => {
    const person = (await makeUser('Catalog Inbox')).id;
    const lines = { app: 'groups' as const, owner: person, ws: person };
    const inbox = { app: 'inbox' as const, owner: person, ws: person };
    await cat.createProduct(lines, { name: 'Team product' });
    const mine = await cat.createProduct(inbox, { name: 'My product' });
    expect((await cat.listCatalog(inbox)).map((p) => p.id)).toEqual([mine.id]);
    expect((await cat.listCatalog(lines)).map((p) => p.name)).toEqual(['Team product']);
  });

  it('la foto: solo imágenes, cambiarla borra la anterior y borrar el producto borra la foto', async () => {
    const ws = (await makeUser('Catalog Photo')).id;
    const s = { app: 'groups' as const, owner: ws, ws };
    const p = await cat.createProduct(s, { name: 'Lamp' });
    await expect(cat.setProductPhoto(s, p.id, new File(['%PDF'], 'spec.pdf', { type: 'application/pdf' }))).rejects.toMatchObject({ code: 'not_image' });
    expect(await storedUrl(p.id)).toBe('');

    const withPhoto = await cat.setProductPhoto(s, p.id, photo('lamp.png'));
    expect(withPhoto.media).toMatchObject({ name: 'lamp.png', type: 'image/png', size: 64 });
    const first = await storedUrl(p.id);
    expect(await cat.productPhotoUrl(s, p.id)).toBe(first);

    await cat.setProductPhoto(s, p.id, photo('lamp-2.png', 80));
    const second = await storedUrl(p.id);
    expect(second).not.toBe(first);
    expect((await cat.listCatalog(s))[0]!.media?.name).toBe('lamp-2.png');

    const removed = await cat.setProductPhoto(s, p.id, null);
    expect(removed.media).toBeUndefined();
    expect(await storedUrl(p.id)).toBe('');

    await cat.setProductPhoto(s, p.id, photo('lamp-3.png'));
    expect(await cat.deleteProduct(s, p.id)).toBe(true);
  });
});
