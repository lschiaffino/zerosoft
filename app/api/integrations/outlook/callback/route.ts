import { after, NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, realUserId, userCanUseApp } from '@/lib/session';
import { upsertIntegration } from '@/lib/integrations';
import { exchangeOutlookCode, graphMe, OUTLOOK_PROVIDER } from '@/lib/microsoft';
import { registerOutlookMailbox, syncOutlookMailbox } from '@/lib/crm-outlook-sync';
import { completeOutlookConnect, INBOX_OUTLOOK_STATE_COOKIE, INBOX_OUTLOOK_STATE_PREFIX, syncOutlook } from '@/lib/inbox/outlook';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const STATE_COOKIE = 'zs-outlook-state';

/** Callback OAuth de Microsoft: valida state, cambia el code por tokens (cifrados) y registra el buzón. */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const sp = req.nextUrl.searchParams;
  const code = sp.get('code');
  const state = sp.get('state');
  // Outlook personal de Inbox: mismo redirect URI, otro state y otra cookie (no necesita el CRM).
  if (state?.startsWith(INBOX_OUTLOOK_STATE_PREFIX)) return inboxCallback(req, realUserId(user), code, state);
  // El correo se sincroniza en el CRM del workspace: sin CRM, no.
  if (!userCanUseApp(user, 'crm')) return NextResponse.json({ error: 'forbidden' }, { status: 403 });

  // El buzón es de la persona (no del workspace): en un team cada miembro conecta el suyo.
  const personId = realUserId(user);
  const cookieState = req.cookies.get(STATE_COOKIE)?.value;

  function out(param: string): NextResponse {
    const r = NextResponse.redirect(new URL(`/app/crm/settings?tab=integrations&outlook=${param}`, req.url));
    r.cookies.delete(STATE_COOKIE);
    return r;
  }

  if (sp.get('error')) return out('denied');
  if (!code || !state || !cookieState || state !== cookieState || !state.startsWith(`${personId}.`)) {
    return out('error');
  }

  const tokens = await exchangeOutlookCode(code);
  if (!tokens.access_token) return out('error');
  const me = await graphMe(tokens.access_token).catch(() => null);
  if (!me?.email) return out('error');

  await upsertIntegration({
    userId: personId,
    provider: OUTLOOK_PROVIDER,
    email: me.email,
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token ?? '',
    expiresAt: Date.now() + (tokens.expires_in ?? 3600) * 1000,
    scope: tokens.scope ?? '',
  });
  await registerOutlookMailbox(user.id, personId);
  // Primera pasada (últimos 30 días) apenas se conecta, sin esperar al cron ni a "Sincronizar ahora".
  // Corre después de responder; si el cron la toma antes, el claim la descarta (locked).
  after(() => syncOutlookMailbox(user.id, personId, { maxMessages: 150 }).catch(() => null));
  return out('connected');
}

/** Vuelta de Microsoft para Inbox: valida el state contra su cookie, guarda la cuenta y trae la bandeja reciente. */
async function inboxCallback(req: NextRequest, personId: string, code: string | null, state: string): Promise<NextResponse> {
  const cookieState = req.cookies.get(INBOX_OUTLOOK_STATE_COOKIE)?.value;
  const done = (result: string) => {
    const r = NextResponse.redirect(new URL(`/app/inbox/settings?outlook=${result}`, req.url));
    r.cookies.delete(INBOX_OUTLOOK_STATE_COOKIE);
    return r;
  };
  if (req.nextUrl.searchParams.get('error')) return done('denied');
  if (!code || !cookieState || state !== cookieState || !state.startsWith(`${INBOX_OUTLOOK_STATE_PREFIX}${personId}.`)) return done('error');
  try {
    const account = await completeOutlookConnect(personId, code);
    // Primera pasada apenas se conecta, después de responder (si el cron la toma antes, sigue desde su cursor).
    after(() => syncOutlook(account).then(() => undefined).catch(() => null));
  } catch (err) {
    return done(err instanceof Error && err.message === 'outlook_scope' ? 'scope' : 'error');
  }
  return done('connected');
}
