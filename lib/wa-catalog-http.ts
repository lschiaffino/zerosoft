/**
 * Las rutas del catálogo (app/api/groups/catalog y app/api/inbox/catalog) hacen lo mismo con otro dueño: cada una
 * resuelve la sesión y pasa el alcance (lib/wa-catalog.ts). Server-only.
 */
import { NextResponse } from 'next/server';
import { ownedFileResponse } from './files/serve';
import { checkSavedMediaLength, savedMediaFile, SavedMediaError } from './saved-reply-media';
import {
  CatalogError,
  catalogFileOwner,
  createProduct,
  deleteProduct,
  listCatalog,
  productPhotoUrl,
  setProductPhoto,
  updateProduct,
  type CatalogInput,
  type CatalogScope,
} from './wa-catalog';

const NO_STORE = { 'Cache-Control': 'no-store' };

function fail(err: unknown): NextResponse {
  if (err instanceof CatalogError || err instanceof SavedMediaError) return NextResponse.json({ error: err.code }, { status: err.status, headers: NO_STORE });
  throw err;
}

/** La lista, o con ?media=<id> la foto de ese producto. */
export async function catalogGet(req: Request, s: CatalogScope): Promise<NextResponse> {
  const media = new URL(req.url).searchParams.get('media');
  if (media) {
    const url = await productPhotoUrl(s, media.slice(0, 100));
    const res = url ? await ownedFileResponse(req, url, catalogFileOwner(s)) : null;
    return (res as NextResponse | null) ?? NextResponse.json({ error: 'not_found' }, { status: 404, headers: NO_STORE });
  }
  return NextResponse.json({ products: await listCatalog(s) }, { headers: NO_STORE });
}

const text = (v: unknown, max: number): string | undefined => (typeof v === 'string' ? v.slice(0, max) : undefined);

/**
 * Crear, o editar con { id }. JSON { id?, name, price?, description?, link? }, o multipart con esos campos y además
 * `file` (la foto, hasta 4 MB) o `removeMedia=1` para sacarla.
 */
export async function catalogPost(req: Request, s: CatalogScope): Promise<NextResponse> {
  try {
    const multipart = (req.headers.get('content-type') ?? '').includes('multipart/form-data');
    let fields: Record<string, unknown>;
    let file: File | null = null;
    let removeMedia = false;
    if (multipart) {
      checkSavedMediaLength(req);
      const form = await req.formData().catch(() => null);
      if (!form) throw new CatalogError('invalid_input', 400);
      fields = Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === 'string'));
      file = savedMediaFile(form.get('file'));
      removeMedia = fields.removeMedia === '1';
    } else {
      const body = (await req.json().catch(() => null)) as unknown;
      if (!body || typeof body !== 'object') throw new CatalogError('invalid_input', 400);
      fields = body as Record<string, unknown>;
    }
    const input: CatalogInput = { name: text(fields.name, 200), price: text(fields.price, 100), description: text(fields.description, 2000), link: text(fields.link, 1000) };
    const id = text(fields.id, 100);
    if (!id) {
      const created = await createProduct(s, input);
      if (!file) return NextResponse.json(created, { status: 201, headers: NO_STORE });
      try {
        return NextResponse.json(await setProductPhoto(s, created.id, file), { status: 201, headers: NO_STORE });
      } catch (err) {
        // Sin la foto el producto no es el que se pidió: no queda a medias.
        await deleteProduct(s, created.id);
        throw err;
      }
    }
    const updated = await updateProduct(s, id, input);
    if (file || (removeMedia && updated.media)) return NextResponse.json(await setProductPhoto(s, id, file), { headers: NO_STORE });
    return NextResponse.json(updated, { headers: NO_STORE });
  } catch (err) {
    return fail(err);
  }
}

/** ?id=<id> */
export async function catalogDelete(req: Request, s: CatalogScope): Promise<NextResponse> {
  const id = (new URL(req.url).searchParams.get('id') ?? '').slice(0, 100);
  return (await deleteProduct(s, id)) ? NextResponse.json({ ok: true }, { headers: NO_STORE }) : NextResponse.json({ error: 'not_found' }, { status: 404, headers: NO_STORE });
}
