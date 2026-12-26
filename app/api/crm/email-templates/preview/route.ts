import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, realUserId } from '@/lib/session';
import { sessionScope } from '@/lib/crm-visibility';
import { sessionFieldViewer } from '@/lib/crm-field-perms';
import { loadTemplateContext, renderEmailTemplate } from '@/lib/crm-email';
import { templatePreviewSchema } from '@/lib/crm-email-schema';
import { invalidBody, unauthorized } from '@/lib/crm-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Render de subject/body con un contacto (y deal) + variables faltantes. Con bodyFormat 'md' el cuerpo es markdown
 * y los valores de las variables entran como texto literal (no se vuelven formato).
 */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const body: unknown = await req.json().catch(() => null);
  const parsed = templatePreviewSchema.safeParse(body);
  if (!parsed.success) return invalidBody(parsed.error);
  const ctx = await loadTemplateContext(user.id, {
    contactId: parsed.data.contactId ?? null,
    dealId: parsed.data.dealId ?? null,
    senderId: realUserId(user),
    // Lo que la persona no ve (registro, empresa, deal o campo oculto) queda como variable vacía.
    access: { scope: await sessionScope(user), viewer: sessionFieldViewer(user) },
  });
  const subject = renderEmailTemplate(parsed.data.subject ?? '', ctx);
  const markdown = parsed.data.bodyFormat === 'md';
  const rendered = renderEmailTemplate(parsed.data.body ?? '', ctx, { markdown });
  return NextResponse.json({
    subject: subject.text,
    body: rendered.text,
    bodyFormat: markdown ? 'md' : 'text',
    missing: [...new Set([...subject.missing, ...rendered.missing])],
  });
}
