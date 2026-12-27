import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, realUserId } from '@/lib/session';
import { personalEmailSettingsSchema } from '@/lib/crm-email-schema';
import { getPersonalNeverLog, NEVER_LOG_MAX, normalizeNeverLog, setPersonalNeverLog } from '@/lib/crm-email-never-log';
import { getEmailSignatureParts, normalizeSignature, setEmailSignature, SIGNATURE_MAX } from '@/lib/crm-email-signature';
import { invalidBody, unauthorized } from '@/lib/crm-http';
import { keepOwnSignatureImages, pruneSignatureImages } from '@/lib/crm-email-signature-image';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Lo tuyo en este workspace: tu lista "Nunca registrar" (se suma a la del workspace para tus emails: Gmail, Outlook,
 * extensión, BCC) y tu firma de email (va al final de los emails que mandás desde una ficha). La firma con formato
 * puede llevar una imagen subida con POST /api/crm/email-settings/personal/image.
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const me = realUserId(user);
  const [neverLog, signature] = await Promise.all([getPersonalNeverLog(user.id, me), getEmailSignatureParts(user.id, me)]);
  // signatureFormat: 'md' si la firma tiene formato (markdown), 'text' si es texto plano.
  return NextResponse.json({ neverLog, signature: signature.body, signatureFormat: signature.format });
}

/** Cambia tu lista "Nunca registrar", tu firma o las dos. Son de cada persona: cualquier miembro edita las suyas y ninguna otra. */
export async function PATCH(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const parsed = personalEmailSettingsSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  const me = realUserId(user);
  const out: { neverLog?: string[]; signature?: string; signatureFormat?: 'text' | 'md' } = {};
  // Todo se valida antes de escribir nada: un pedido con una parte inválida no deja la otra a medio guardar.
  let entries: string[] | null = null;
  if (parsed.data.neverLog !== undefined) {
    const normalized = normalizeNeverLog(parsed.data.neverLog);
    if (normalized.invalid.length) return NextResponse.json({ error: 'invalid_entries', invalid: normalized.invalid.slice(0, 20) }, { status: 400 });
    if (normalized.entries.length > NEVER_LOG_MAX) return NextResponse.json({ error: 'too_many', max: NEVER_LOG_MAX }, { status: 400 });
    entries = normalized.entries;
  }
  if (parsed.data.signature !== undefined && normalizeSignature(parsed.data.signature).length > SIGNATURE_MAX) {
    return NextResponse.json({ error: 'signature_too_long', max: SIGNATURE_MAX }, { status: 400 });
  }
  if (entries) {
    await setPersonalNeverLog(user.id, me, entries);
    out.neverLog = entries;
  }
  if (parsed.data.signature !== undefined) {
    const format = parsed.data.signatureFormat === 'md' ? 'md' : 'text';
    // Con formato puede llevar una imagen (un logo): solo las que la persona subió para su firma; el resto queda como texto.
    const body = format === 'md' ? await keepOwnSignatureImages(user.id, me, parsed.data.signature) : parsed.data.signature;
    out.signature = await setEmailSignature(user.id, me, body, format);
    out.signatureFormat = format;
    // Las imágenes de firma que ya no se usan se borran (best effort).
    await pruneSignatureImages(user.id, me, format === 'md' ? out.signature : '').catch(() => undefined);
  }
  return NextResponse.json(out);
}
