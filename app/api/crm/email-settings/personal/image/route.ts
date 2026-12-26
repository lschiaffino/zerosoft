import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, realUserId } from '@/lib/session';
import { crmError, limitAction, unauthorized } from '@/lib/crm-http';
import { saveSignatureImage, SignatureImageError } from '@/lib/crm-email-signature-image';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Sube una imagen para tu firma de email (multipart `file`: PNG, JPG, GIF o WebP de hasta 1 MB) y devuelve
 * { url, filename }. La imagen es tuya: nadie más la abre desde la app. Queda en tu firma cuando la guardás
 * (PATCH /api/crm/email-settings/personal) con `![texto](url)` en el markdown.
 */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const me = realUserId(user);
  const limited = await limitAction(me, 'signature-image', 30, 3600);
  if (limited) return limited;
  const form = await req.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof Blob) || file.size === 0) return crmError(400, 'invalid_input');
  // El tope se revisa antes de leer el archivo entero.
  if (file.size > 1024 * 1024) return crmError(413, 'signature_image_too_large');
  try {
    const saved = await saveSignatureImage(user.id, me, {
      name: (file as File).name || 'signature.png',
      type: file.type || 'application/octet-stream',
      data: Buffer.from(await file.arrayBuffer()),
    });
    return NextResponse.json(saved, { status: 201 });
  } catch (err) {
    if (err instanceof SignatureImageError) return crmError(err.status, err.code);
    throw err;
  }
}
