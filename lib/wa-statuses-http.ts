import { NextResponse } from 'next/server';

const INLINE = /^(image\/(jpeg|png|webp|gif)|video\/(mp4|webm))$/;

/**
 * La foto o el video de un estado, para mostrar en la página: solo tipos que el navegador muestra, sin adivinar el
 * tipo, en la caché privada (vence con el estado).
 */
export function statusMediaResponse(file: { data: Buffer; mimetype: string }, storedType: string): NextResponse {
  const mime = (file.mimetype || storedType).split(';')[0].trim().toLowerCase();
  if (!INLINE.test(mime)) return NextResponse.json({ error: 'unsupported' }, { status: 415 });
  return new NextResponse(new Uint8Array(file.data), {
    headers: {
      'content-type': mime,
      'content-length': String(file.data.length),
      'cache-control': 'private, max-age=3600',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; sandbox",
    },
  });
}
