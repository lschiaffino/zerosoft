/**
 * El catálogo de productos del lado del navegador (Lines y Inbox, lib/wa-catalog.ts): el tipo, la ruta de cada app y
 * el pie que sale con la foto. Sin imports de servidor.
 */

export type CatalogApi = '/api/groups/catalog' | '/api/inbox/catalog';

export interface CatalogProductDto {
  id: string;
  name: string;
  price: string;
  description: string;
  link: string;
  media?: { name: string; type: string; size: number };
}

/** La foto de un producto (la ruta chequea la sesión). `v` cambia con la foto, para no ver la vieja del caché. */
export function catalogPhotoUrl(api: CatalogApi, p: Pick<CatalogProductDto, 'id' | 'media'>): string {
  return `${api}?media=${encodeURIComponent(p.id)}&v=${encodeURIComponent(`${p.media?.name ?? ''}-${p.media?.size ?? 0}`)}`;
}

/** El pie que sale con la foto (o el texto, sin foto): el nombre en negrita como en WhatsApp, precio, descripción y link. */
export function catalogCaption(p: Pick<CatalogProductDto, 'name' | 'price' | 'description' | 'link'>): string {
  return [`*${p.name}*`, p.price, p.description, p.link].map((x) => x.trim()).filter(Boolean).join('\n');
}

/** Un producto coincide si todas las palabras están en el nombre, el precio o la descripción. */
export function catalogMatches(p: CatalogProductDto, q: string): boolean {
  const hay = `${p.name} ${p.price} ${p.description}`.toLocaleLowerCase();
  return q
    .toLocaleLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => hay.includes(w));
}
