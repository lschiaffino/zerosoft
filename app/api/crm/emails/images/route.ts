import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, realUserId } from '@/lib/session';
import { crmError, limitAction, notFound, unauthorized } from '@/lib/crm-http';
import { sessionScope } from '@/lib/crm-visibility';
import { canSeeEmailImageRecord, EmailImageError, saveEmailBodyImage, type EmailImageRecord } from '@/lib/crm-email-body-images';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const RECORD_TYPES = ['contact', 'company', 'deal', 'ticket', 'lead', 'objectRecord'] as const;

/**
 * Sube una imagen para el cuerpo de un email o de una nota que se escribe desde una ficha (multipart: `file`,
 * `recordType` y `recordId`; PNG, JPG, GIF o WebP de hasta 1 MB) y devuelve { url, filename }. Leads y registros de
 * objetos propios no mandan email: solo la usan sus notas. Va en el cuerpo como `![texto](url)`
 * (con bodyFormat 'md' en POST /api/crm/emails) y viaja dentro del email. La imagen es de ese registro: la abre
 * desde la app solo quien lo ve. Un registro que la persona no ve responde 404.
 */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const me = realUserId(user);
  const limited = await limitAction(me, 'email-image', 60, 3600);
  if (limited) return limited;
  const form = await req.formData().catch(() => null);
  const file = form?.get('file');
  const recordType = String(form?.get('recordType') ?? '');
  const recordId = String(form?.get('recordId') ?? '');
  if (!(file instanceof Blob) || file.size === 0) return crmError(400, 'invalid_input');
  if (!(RECORD_TYPES as readonly string[]).includes(recordType) || !recordId || recordId.length > 64) return crmError(400, 'invalid_input');
  // El tope se revisa antes de leer el archivo entero.
  if (file.size > 1024 * 1024) return crmError(413, 'email_image_too_large');
  const record = { type: recordType, id: recordId } as EmailImageRecord;
  if (!(await canSeeEmailImageRecord(user.id, record, (await sessionScope(user)) ?? undefined))) return notFound();
  try {
    const saved = await saveEmailBodyImage(user.id, me, record, {
      name: (file as File).name || 'image.png',
      type: file.type || 'application/octet-stream',
      data: Buffer.from(await file.arrayBuffer()),
    });
    return NextResponse.json(saved, { status: 201 });
  } catch (err) {
    if (err instanceof EmailImageError) return crmError(err.status, err.code);
    throw err;
  }
}
