import { NextResponse } from 'next/server';
import { getSettings, updateSettings } from '@/lib/groups';
import { auditLinesAdmin, groupsSession, readJson } from '@/lib/groups-http';
import type { GroupsSettings } from '@/lib/groups-rules';
import { requestLocale } from '@/lib/request-locale';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Reglas de tickets, SLA (con su email), umbral y modo de "sin responder". */
export async function GET() {
  const s = await groupsSession();
  if (s instanceof NextResponse) return s;
  return NextResponse.json(await getSettings(s.ws));
}

/**
 * Admins y admins de Lines (`lines.admin`). Un admin de Lines no cambia lo que
 * sale de Lines: los emails extra del SLA (direcciones de afuera) ni el agente
 * de Agents que contesta (otra app). Si los manda distintos, 403.
 */
export async function PATCH(req: Request) {
  const s = await groupsSession({ write: true, linesAdmin: true });
  if (s instanceof NextResponse) return s;
  const b = (await readJson(req)) as Partial<GroupsSettings>;
  if (!s.isAdmin) {
    const cur = await getSettings(s.ws);
    const same = (a: unknown, c: unknown) => JSON.stringify(a) === JSON.stringify(c);
    if ((b.slaEmailExtra !== undefined && !same(b.slaEmailExtra, cur.slaEmailExtra)) || (b.defaultAgentId !== undefined && !same(b.defaultAgentId, cur.defaultAgentId))) {
      return NextResponse.json({ error: 'admins_only' }, { status: 403 });
    }
    delete b.slaEmailExtra;
    delete b.defaultAgentId;
  }
  // Los emails del workspace (SLA) salen en el idioma de quien guarda los ajustes.
  const cookie = /(?:^|;\s*)NEXT_LOCALE=([^;]+)/.exec(req.headers.get('cookie') ?? '')?.[1];
  const locale = (typeof b.locale === 'string' ? b.locale : requestLocale(cookie, req.headers.get('accept-language'))) as GroupsSettings['locale'];
  await auditLinesAdmin(s, 'settings.update', { fields: Object.keys(b).filter((k) => k !== 'locale').slice(0, 20) });
  const saved = await updateSettings(s.ws, { ...b, locale });
  return NextResponse.json(saved);
}
