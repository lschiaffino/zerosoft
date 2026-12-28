import { NextResponse } from 'next/server';
import { groupsSession } from '@/lib/groups-http';
import { catalogDelete, catalogGet, catalogPost } from '@/lib/wa-catalog-http';
import type { CatalogScope } from '@/lib/wa-catalog';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Catálogo de productos de Lines, como el de WhatsApp Business: uno por workspace, lo arma y lo usa todo el equipo
 * (lib/wa-catalog.ts). GET lista; GET ?media=<id> baja la foto de un producto.
 */
const scope = (ws: string): CatalogScope => ({ app: 'groups', owner: ws, ws });

export async function GET(req: Request) {
  const s = await groupsSession();
  if (s instanceof NextResponse) return s;
  return catalogGet(req, scope(s.ws));
}

/** Crear, o editar con { id }: JSON o multipart con la foto en `file` (hasta 4 MB) o `removeMedia=1`. */
export async function POST(req: Request) {
  const s = await groupsSession({ write: true });
  if (s instanceof NextResponse) return s;
  return catalogPost(req, scope(s.ws));
}

/** ?id=<id> */
export async function DELETE(req: Request) {
  const s = await groupsSession({ write: true });
  if (s instanceof NextResponse) return s;
  return catalogDelete(req, scope(s.ws));
}
