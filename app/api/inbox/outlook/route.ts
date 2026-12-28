import { NextResponse } from 'next/server';
import { getCurrentUser, realUserId } from '@/lib/session';
import { delegatedIdentity } from '@/lib/mcp/identity';
import { inboxOutlookAuthUrl, INBOX_OUTLOOK_STATE_COOKIE, INBOX_OUTLOOK_STATE_PREFIX, outlookAvailable } from '@/lib/inbox/outlook';
import { iJson } from '@/lib/inbox/http';
import { signInToConnect } from '@/lib/oauth-signin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Conectar Outlook / Microsoft 365: redirige a Microsoft con el state en una cookie httpOnly. La vuelta llega al
 * callback de Outlook de la suite (el redirect URI ya registrado en Entra ID para el CRM), que reconoce el prefijo
 * "inbox." y la pasa a Inbox. Con el Graph simulado (MS_GRAPH_FAKE) la "autorización" vuelve directo al callback.
 * Sincronizar ahora es la misma ruta que Gmail (POST /api/inbox/gmail, por proveedor).
 */
export async function GET(req: Request) {
  if (delegatedIdentity()) return iJson({ error: 'unauthorized' }, 401);
  const user = await getCurrentUser();
  if (!user) return signInToConnect(req);
  const owner = realUserId(user);
  if (!outlookAvailable()) {
    const settings = new URL('/app/inbox/settings', req.url);
    settings.searchParams.set('outlook', 'unavailable');
    return NextResponse.redirect(settings);
  }
  const state = `${INBOX_OUTLOOK_STATE_PREFIX}${owner}.${crypto.randomUUID()}`;
  const res = NextResponse.redirect(inboxOutlookAuthUrl(state));
  res.cookies.set(INBOX_OUTLOOK_STATE_COOKIE, state, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 600 });
  return res;
}
