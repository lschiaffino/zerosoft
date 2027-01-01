import { iJson, inboxInternal, withOwner } from '@/lib/inbox/http';
import { isInternalHandle } from '@/lib/internal-contacts';
import { limitByIp } from '@/lib/rate-limit';
import { limitWrites } from '@/lib/write-limit';
import { InboxError } from '@/lib/inbox/types';
import { personCard, reactionDetails, sendMyPresence, setBlocked, sharedContent, threadCommonGroups, type SharedKind } from '@/lib/inbox/wa-meta';
import { makeSummary, readSummary } from '@/lib/inbox/wa-summary';
import { MEMBER_ACTIONS } from '@/lib/wa-group-members';
import { getCurrentUser } from '@/lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

const KINDS: SharedKind[] = ['media', 'docs', 'links', 'starred'];

/**
 * Panel de info de un chat de WhatsApp: ?part=shared&kind=media|docs|links|starred
 * (lo compartido en el chat), ?part=summary (el resumen guardado) o
 * ?part=person&phone=<dígitos> (la ficha de una persona del grupo) o
 * ?part=reactions&messages=<id>,<id> (quién reaccionó a esos mensajes) o
 * ?part=info&message=<id> (la Info de un mensaje propio: quién lo recibió y lo leyó) o
 * ?part=notes (las notas propias del chat, para su pestaña: sin armar la conversación) o
 * ?part=common (los grupos en común de un 1:1, para el panel: fuera de abrir el chat) o
 * ?part=crm (el contacto, la empresa y los negocios del CRM de zerosoft vinculados, con la visibilidad del CRM) o
 * ?part=ai (si hay IA para la pestaña AI del panel; no llama a ningún modelo) o
 * ?part=sender (un hilo de correo: la persona, perfiles y teléfonos de su firma y los otros hilos con ella) o
 * ?part=senderCompany (su empresa, del sitio de su dominio; lib/inbox/email-person.ts). Las notas y el CRM valen
 * también para un hilo de correo.
 */
export async function GET(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return withOwner(async (owner) => {
    const sp = new URL(req.url).searchParams;
    if (sp.get('part') === 'summary') return iJson({ summary: await readSummary(owner, id) });
    if (sp.get('part') === 'common') return iJson({ commonGroups: await threadCommonGroups(owner, id) });
    // El CRM de zerosoft del chat (lib/inbox/crm.ts): null si quien mira no usa el CRM del workspace activo.
    if (sp.get('part') === 'crm') {
      const [{ inboxCrm }, user] = await Promise.all([import('@/lib/inbox/crm'), getCurrentUser()]);
      if (!user) throw new InboxError('unauthorized', 401);
      return iJson({ crm: await inboxCrm(user, owner, id) });
    }
    // Las notas del chat (solo las ve la persona dueña de la bandeja): una fila, sin mensajes ni la info de WhatsApp.
    if (sp.get('part') === 'notes') {
      const { getThreadRow } = await import('@/lib/inbox/core');
      return iJson({ notes: (await getThreadRow(owner, id)).notes ?? '' });
    }
    // La persona de un hilo de correo (el panel de la persona, como el de Superhuman).
    if (sp.get('part') === 'sender') {
      const { emailPerson } = await import('@/lib/inbox/email-person');
      return iJson({ person: await emailPerson(owner, id) });
    }
    // Su empresa: lo que publica el sitio de su dominio (aparte, porque baja una página).
    if (sp.get('part') === 'senderCompany') {
      const limited = await limitByIp(req, 'inbox-sender-company', 60, 60).catch(() => null);
      if (limited) return limited;
      const { emailCompany } = await import('@/lib/inbox/email-person');
      return iJson({ company: await emailCompany(owner, id) });
    }
    // La pestaña AI: si hay IA (el chat tiene que ser de la persona igual).
    if (sp.get('part') === 'ai') {
      const [{ getThreadRow }, { inboxAiTabState }] = await Promise.all([import('@/lib/inbox/core'), import('@/lib/inbox/insights')]);
      await getThreadRow(owner, id);
      return iJson({ ai: await inboxAiTabState() });
    }
    // La ficha de una persona del grupo (foto o nombre de quien escribió).
    if (sp.get('part') === 'person') {
      const person = await personCard(owner, id, (sp.get('phone') ?? '').slice(0, 30));
      // Interno (lib/internal-contacts.ts): lo marca el workspace; un admin lo puede cambiar desde la ficha.
      const internal = await inboxInternal();
      const on = !person.me && isInternalHandle(internal.set, person.phone);
      return iJson({ person: { ...person, ...(on ? { internal: true } : {}), ...(internal.admin && !person.me ? { canMarkInternal: true } : {}) } });
    }
    // Quién reaccionó a esos mensajes del chat (el cuadro de reacciones).
    if (sp.get('part') === 'reactions') {
      const ids = (sp.get('messages') ?? '').split(',').map((x) => x.trim().slice(0, 100)).filter(Boolean).slice(0, 30);
      return iJson({ reactions: await reactionDetails(owner, id, ids) });
    }
    // Info de un mensaje propio: quién lo recibió y lo leyó, con sus horas (lib/inbox/wa-receipts.ts).
    if (sp.get('part') === 'info') {
      const { inboxMessageInfo } = await import('@/lib/inbox/wa-receipts');
      return iJson({ info: await inboxMessageInfo(owner, id, (sp.get('message') ?? '').slice(0, 100)) });
    }
    const kind = sp.get('kind') as SharedKind;
    if (!KINDS.includes(kind)) throw new InboxError('invalid_input', 400);
    return iJson({ items: await sharedContent(owner, id, kind) });
  });
}

/**
 * { action: 'summary' } pide un resumen nuevo a la IA; { action: 'insights', range, locale } arma la pestaña AI
 * (sin guardar nada), { action: 'aiAsk', question } le pregunta sobre el chat y { action: 'aiTask', title, notes?,
 * priority? } crea el seguimiento aprobado en CRM › Tareas; { action: 'block' |
 * 'unblock' } bloquea en WhatsApp; { action: 'presence', state } manda
 * "escribiendo", "grabando" o se suscribe a la presencia del chat ("paused");
 * { action: 'fetchMissing' } "Traer mensajes que faltan" ({ action: 'fetchMissingStatus' } dice cómo va);
 * { action: 'fetchMissing', auto: true } le pide al teléfono el historial de un chat con huecos;
 * { action: 'loadOlder' } le pide los mensajes anteriores al más viejo guardado;
 * { action: 'members', op, phones } agrega, quita o cambia admins del grupo (resultado por persona),
 * { action: 'invite', revoke? } da el link y { action: 'inviteSend', phones, text } lo manda por 1:1,
 * { action: 'crm', crmContactId?, crmCompanyId? } vincula el chat al CRM de zerosoft (lib/inbox/crm.ts).
 */
export async function POST(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const b = (await req.json().catch(() => null)) as { action?: unknown; state?: unknown } | null;
  if (b?.action === 'presence') {
    const limitedP = await limitByIp(req, 'inbox-presence', 120, 60).catch(() => null);
    if (limitedP) return limitedP;
    const state = b.state === 'composing' || b.state === 'recording' ? b.state : 'paused';
    return withOwner(async (owner) => {
      await sendMyPresence(owner, id, state);
      return iJson({ ok: true });
    });
  }
  if (b?.action === 'fetchMissing' && (b as { auto?: unknown }).auto !== true) {
    // "Traer mensajes que faltan" a mano: anclas exactas alrededor de los huecos y antes del último mensaje.
    const limitedR = await limitByIp(req, 'inbox-refresh-missing', 30, 60).catch(() => null);
    if (limitedR) return limitedR;
    return withOwner(async (owner) => {
      const { requestRefresh, refreshResponse } = await import('@/lib/wa-history-gaps');
      const out = await requestRefresh('inbox', owner, id);
      if (!out) throw new InboxError('not_found', 404);
      const r = refreshResponse(out);
      return iJson(r.body, r.status);
    });
  }
  if (b?.action === 'fetchMissingStatus') {
    return withOwner(async (owner) => {
      const { requestRefreshStatus } = await import('@/lib/wa-history-gaps');
      const st = await requestRefreshStatus('inbox', owner, id);
      if (!st) throw new InboxError('not_found', 404);
      return iJson(st);
    });
  }
  if (b?.action === 'fetchMissing') {
    // El historial del chat desde el teléfono (mensajes que WhatsApp no pudo entregar, lib/wa-history-gaps.ts).
    const auto = (b as { auto?: unknown }).auto === true;
    return withOwner(async (owner) => {
      const { requestChatHistory, historyResponse } = await import('@/lib/wa-history-gaps');
      const out = await requestChatHistory('inbox', owner, id, { auto });
      if (!out) throw new InboxError('not_found', 404);
      const r = historyResponse(out, auto);
      return iJson(r.body, r.status);
    });
  }
  if (b?.action === 'loadOlder') {
    // "Cargar mensajes anteriores": le pide al teléfono los anteriores al más viejo guardado (lib/wa-history-gaps.ts).
    const limitedO = await limitByIp(req, 'inbox-load-older', 60, 60).catch(() => null);
    if (limitedO) return limitedO;
    return withOwner(async (owner) => {
      const { requestOlderHistory, olderResponse } = await import('@/lib/wa-history-gaps');
      const out = await requestOlderHistory('inbox', owner, id);
      if (!out) throw new InboxError('not_found', 404);
      const r = olderResponse(out);
      return iJson(r.body, r.status);
    });
  }
  // Miembros del grupo: { action: 'members', op: add|remove|promote|demote, phones }, { action: 'invite', revoke? }
  // (el link) y { action: 'inviteSend', phones, text } (el link por 1:1 a quienes WhatsApp no dejó agregar).
  // { action: 'groupInfo', name?, description? } cambia el nombre o la descripción del grupo en WhatsApp.
  // { action: 'leave' } sale del grupo en WhatsApp; el chat queda de solo lectura (lib/inbox/wa-group-members.ts).
  // { action: 'groupSettings', announce?, locked?, ephemeral?, picture? } cambia los ajustes y la foto del grupo.
  // { action: 'ephemeral', ephemeral } los mensajes temporales de un chat 1:1.
  if (b?.action === 'ephemeral') {
    const limitedE = await limitByIp(req, 'inbox-group-members', 60, 60).catch(() => null);
    if (limitedE) return limitedE;
    const seconds = (b as { ephemeral?: unknown }).ephemeral;
    return withOwner(async (owner) => {
      const { updateChatEphemeralThread } = await import('@/lib/inbox/wa-group-members');
      return iJson(await updateChatEphemeralThread(owner, id, seconds));
    });
  }
  if (b?.action === 'members' || b?.action === 'invite' || b?.action === 'inviteSend' || b?.action === 'groupInfo' || b?.action === 'leave' || b?.action === 'groupSettings') {
    const limitedM = await limitByIp(req, 'inbox-group-members', 60, 60).catch(() => null);
    if (limitedM) return limitedM;
    const body = b as { op?: unknown; phones?: unknown; revoke?: unknown; text?: unknown; name?: unknown; description?: unknown; announce?: unknown; locked?: unknown; ephemeral?: unknown; picture?: unknown };
    return withOwner(async (owner) => {
      const { updateGroupMembers, groupInviteLinkFor, sendGroupInvites, updateGroupInfo, leaveGroupThread, updateGroupSettingsThread } = await import('@/lib/inbox/wa-group-members');
      if (b.action === 'leave') return iJson(await leaveGroupThread(owner, id));
      if (b.action === 'groupSettings') return iJson(await updateGroupSettingsThread(owner, id, { announce: body.announce, locked: body.locked, ephemeral: body.ephemeral, picture: body.picture }));
      if (b.action === 'groupInfo') return iJson(await updateGroupInfo(owner, id, { name: body.name, description: body.description }));
      if (b.action === 'invite') return iJson({ link: await groupInviteLinkFor(owner, id, body.revoke === true) });
      if (b.action === 'inviteSend') return iJson({ results: await sendGroupInvites(owner, id, body.phones, body.text) });
      const op = MEMBER_ACTIONS.find((a) => a === body.op);
      if (!op) throw new InboxError('invalid_input', 400);
      return iJson(await updateGroupMembers(owner, id, op, body.phones));
    });
  }
  // { action: 'crm', crmContactId?, crmCompanyId? }: vincula o desvincula (null) el contacto o la empresa del CRM.
  if (b?.action === 'crm') {
    const body = b as { crmContactId?: unknown; crmCompanyId?: unknown };
    // null desvincula; un id es un texto de 1 a 100; lo que no está no se toca. Cualquier otra cosa es invalid_input.
    const ref = (v: unknown) => (v === undefined || v === null ? v : typeof v === 'string' && v.length >= 1 && v.length <= 100 ? v : false);
    const contactRef = ref(body.crmContactId);
    const companyRef = ref(body.crmCompanyId);
    return withOwner(async (owner) => {
      if (contactRef === false || companyRef === false || (contactRef === undefined && companyRef === undefined)) throw new InboxError('invalid_input', 400);
      const limitedW = await limitWrites('inbox', owner);
      if (limitedW) return limitedW;
      const user = await getCurrentUser();
      if (!user) throw new InboxError('unauthorized', 401);
      const { linkInboxCrm } = await import('@/lib/inbox/crm');
      return iJson({ crm: await linkInboxCrm(user, owner, id, { crmContactId: contactRef, crmCompanyId: companyRef }) });
    });
  }
  const limited = await limitByIp(req, 'inbox-ai', 60, 60).catch(() => null);
  if (limited) return limited;
  return withOwner(async (owner) => {
    if (b?.action === 'summary') return iJson({ summary: await makeSummary(owner, id) });
    // La pestaña AI (lib/inbox/insights.ts): resumen, preguntas, compromisos, respuestas sugeridas y ánimo. No guarda nada.
    if (b?.action === 'insights') {
      const body = b as { range?: unknown; locale?: unknown };
      const { parseInsightRange } = await import('@/lib/wa-insights');
      const range = parseInsightRange(body.range);
      if (!range) throw new InboxError('invalid_input', 400);
      const locale = body.locale === 'es' || body.locale === 'pt' ? body.locale : 'en';
      const { inboxChatInsights, inboxCanCreateTasks } = await import('@/lib/inbox/insights');
      // canCreate: si la persona usa el CRM del workspace activo (los seguimientos propuestos van a CRM › Tareas).
      return iJson({ insights: await inboxChatInsights(owner, id, range, locale), canCreate: await inboxCanCreateTasks() });
    }
    // Una pregunta sobre el chat ({ action: 'aiAsk', question, locale }) y crear un seguimiento propuesto que la
    // persona aprobó ({ action: 'aiTask', title, notes?, priority? }, a CRM › Tareas a su nombre).
    if (b?.action === 'aiAsk') {
      const body = b as { question?: unknown; locale?: unknown };
      const locale = body.locale === 'es' || body.locale === 'pt' ? body.locale : 'en';
      const { inboxChatAsk } = await import('@/lib/inbox/insights');
      return iJson(await inboxChatAsk(owner, id, typeof body.question === 'string' ? body.question : '', locale));
    }
    if (b?.action === 'aiTask') {
      const limitedT = await limitWrites('inbox', owner);
      if (limitedT) return limitedT;
      const { createInsightTask } = await import('@/lib/inbox/insights');
      return iJson({ task: await createInsightTask(owner, id, b as { title?: unknown; notes?: unknown; priority?: unknown }) }, 201);
    }
    if (b?.action === 'block' || b?.action === 'unblock') {
      await setBlocked(owner, id, b.action === 'block');
      return iJson({ ok: true });
    }
    throw new InboxError('invalid_input', 400);
  });
}
