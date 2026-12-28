import { NextRequest } from 'next/server';
import { z } from 'zod';
import { canEditCall, getCallRow } from '@/lib/calls/core';
import { draftFollowUp } from '@/lib/calls/ai';
import { FOLLOWUP_STYLES } from '@/lib/calls/followup';
import { memberEmails } from '@/lib/calls/schedule';
import { getSettings } from '@/lib/calls/settings';
import { callsActor, callsLimit, cFail, cJson, parseBody } from '@/lib/calls/http';
import { appBaseUrl } from '@/lib/calendar-notify';
import { CallsError, isExternalAttendee, parseJson, type Attendee, type CallAnalysis, type Speaker, type Utterance } from '@/lib/calls/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({ style: z.enum(FOLLOWUP_STYLES).optional(), locale: z.enum(['en', 'es', 'pt']).optional() });

/**
 * POST: borrador del email de seguimiento (asunto, cuerpo y los invitados de
 * afuera como destinatarios). Solo quien puede editar la llamada: el borrador
 * puede llevar el link público. No se guarda ni se manda.
 */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const a = await callsActor();
  if ('res' in a) return a.res;
  const limited = await callsLimit(req, 'followup', 30, 3600, a.actor.person);
  if (limited) return limited;
  try {
    const { id } = await ctx.params;
    const input = await parseBody(req, schema);
    const row = await getCallRow(a.actor, id);
    if (!canEditCall(a.actor, row)) throw new CallsError('forbidden', 403);
    if (row.status !== 'ready') throw new CallsError('not_ready', 409);
    const [members, settings] = await Promise.all([memberEmails(a.actor.ws), getSettings(a.actor.ws)]);
    const external = parseJson<Attendee[]>(row.attendees, []).filter((x) => isExternalAttendee(x, a.actor.email, members));
    const locale = input.locale ?? 'en';
    const draft = await draftFollowUp({
      ws: a.actor.ws,
      title: row.title,
      utterances: parseJson<Utterance[]>(row.transcript, []),
      speakers: parseJson<Speaker[]>(row.speakers, []),
      analysis: parseJson<CallAnalysis | null>(row.analysis, null),
      recipientNames: external.map((x) => x.name).filter(Boolean),
      senderName: a.actor.name,
      shareUrl: row.share_token ? `${appBaseUrl()}/${locale}/call/${row.share_token}` : null,
      style: input.style ?? 'recap',
      language: row.language || locale,
      costTier: settings.costTier,
    });
    return cJson({ draft: { ...draft, to: [...new Set(external.map((x) => x.email.toLowerCase()))].slice(0, 20) } });
  } catch (err) {
    return cFail(err);
  }
}
