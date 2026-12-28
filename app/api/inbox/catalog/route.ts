import { withOwnerWs } from '@/lib/inbox/http';
import { catalogDelete, catalogGet, catalogPost } from '@/lib/wa-catalog-http';
import type { CatalogScope } from '@/lib/wa-catalog';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Catálogo de productos de Inbox, como el de WhatsApp Business: el de cada persona, privado como el resto de su
 * Inbox (lib/wa-catalog.ts). GET lista; GET ?media=<id> baja la foto de un producto.
 */
const scope = (owner: string, ws: string): CatalogScope => ({ app: 'inbox', owner, ws });

export async function GET(req: Request) {
  return withOwnerWs((owner, { ws }) => catalogGet(req, scope(owner, ws)));
}

/** Crear, o editar con { id }: JSON o multipart con la foto en `file` (hasta 4 MB) o `removeMedia=1`. */
export async function POST(req: Request) {
  return withOwnerWs((owner, { ws }) => catalogPost(req, scope(owner, ws)));
}

/** ?id=<id> */
export async function DELETE(req: Request) {
  return withOwnerWs((owner, { ws }) => catalogDelete(req, scope(owner, ws)));
}
