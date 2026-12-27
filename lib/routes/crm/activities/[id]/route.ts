import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/session';
import { canSeeActivity, canSeeActivityRefs, sessionScope, assertVisibleRefs } from '@/lib/crm-visibility';
import { isChatHidden, redactChatTask, sessionChatReader, unmaskChatTaskEdit } from '@/lib/crm-chat-privacy';
import { deleteActivity, getActivity, updateActivity } from '@/lib/crm';
import { unpinSiblings } from '@/lib/crm-timeline';
import { mentionablePeople, mentionsNotNotified, notifyMentionsDetailed } from '@/lib/crm-mention-notify';
import { requestLocale } from '@/lib/request-locale';
import { canChangeTaskQueue, getQueue, maskQueueRefs, sessionQueueViewer } from '@/lib/crm-task-queues';
import { activityUpdateSchema } from '@/lib/crm-schema';
import { setActivityLinks } from '@/lib/crm-activity-links';
import { cleanInvitees, inviteAfterUpdate, meetingStart, readInvite, sendMeetingInvite } from '@/lib/crm-meeting-invite';
import { bodyTooLong } from '@/lib/crm-note-format';
import { catchRef, crmError, CrmRefError, invalidBody, notFound, unauthorized } from '@/lib/crm-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const scope = await sessionScope(user);
  if (!(await canSeeActivity(user.id, params.id, scope))) return notFound();

  const body: unknown = await req.json().catch(() => null);
  const parsed = activityUpdateSchema.safeParse(body);
  if (!parsed.success) return invalidBody(parsed.error);
  if (bodyTooLong(parsed.data, (await getActivity(user.id, params.id))?.type)) return crmError(400, 'invalid_input');
  if (parsed.data.inviteTo?.length) {
    if (cleanInvitees(parsed.data.inviteTo) === null) return crmError(400, 'invalid_email');
    // Solo una reunión con fecha se invita.
    const cur = await getActivity(user.id, params.id);
    const due = parsed.data.dueAt !== undefined ? parsed.data.dueAt : cur?.due_at;
    if ((parsed.data.type ?? cur?.type) !== 'meeting' || !due) return crmError(400, 'invalid_input');
  }
  // Asociar a otro registro (timeline › Asociaciones): solo a registros que la persona ve.
  const { contactId, companyId, dealId } = parsed.data;
  if (
    (contactId || companyId || dealId) &&
    !(await canSeeActivityRefs(user.id, { contact_id: contactId ?? null, company_id: companyId ?? null, deal_id: dealId ?? null }, scope))
  ) {
    return notFound();
  }

  // Cola de tareas: solo una que la persona ve.
  if (parsed.data.queueId && !(await getQueue(sessionQueueViewer(user), parsed.data.queueId))) return crmError(400, 'invalid_queue');
  // Ni sacarla de una cola que no ve (la privada de otra persona).
  if (parsed.data.queueId !== undefined && !(await canChangeTaskQueue(sessionQueueViewer(user), params.id))) return crmError(400, 'invalid_queue');

  // Tarea de un chat de Lines que la persona no ve: puede completarla, moverla o reasignarla, pero no
  // reescribir un texto que no ve, y la respuesta tampoco lo trae.
  const locale = requestLocale(req.cookies.get('NEXT_LOCALE')?.value, req.headers.get('accept-language'));
  const reader = await sessionChatReader(user, locale);
  // Cambiar el tipo o el formato también reescribe el texto (lib/crm.ts bodyToStore).
  const textEdit =
    parsed.data.subject !== undefined || parsed.data.body !== undefined || parsed.data.bodyFormat !== undefined || parsed.data.type !== undefined;
  if (textEdit && (await isChatHidden(user.id, params.id, reader))) return crmError(403, 'chat_private');
  // No se vincula un registro que la persona no ve (mismo error que un id que no existe).
  const refsHidden = await catchRef(assertVisibleRefs(user.id, parsed.data, await sessionScope(user)));
  if (refsHidden instanceof CrmRefError) return crmError(400, refsHidden.code);
  const before = await getActivity(user.id, params.id);
  // Una sola fijada por registro (como en HubSpot): fijar esta desfija las otras de sus registros.
  if (parsed.data.pinned === true) await unpinSiblings(user.id, params.id);
  // Con los teléfonos ocultos el texto llegó enmascarado: los números guardados no se pierden al editar.
  const updated = await catchRef(updateActivity(user.id, params.id, await unmaskChatTaskEdit(user.id, params.id, reader, parsed.data)));
  if (updated instanceof CrmRefError) return crmError(400, updated.code);
  if (!updated) return notFound();
  // Más contactos, empresas y deals (timeline › Asociaciones): los que la persona no ve se conservan.
  if (parsed.data.extraContactIds !== undefined || parsed.data.extraCompanyIds !== undefined || parsed.data.extraDealIds !== undefined) {
    await setActivityLinks(user.id, params.id, parsed.data, { scope });
  }
  // Invitación de calendario: invitar, cambiar invitados o mandar el horario nuevo; vacío la cancela.
  if (before && updated.type === 'meeting' && (parsed.data.inviteTo !== undefined || before.invite_to)) {
    const person = user.actingUser ?? user;
    await inviteAfterUpdate(user.id, before, updated, {
      inviteTo: parsed.data.inviteTo,
      timeZone: parsed.data.inviteTimeZone,
      organizer: { name: person.name ?? '', email: person.email },
      locale,
    }).catch(() => 0);
  }
  const [activity] = await maskQueueRefs(sessionQueueViewer(user), [(await redactChatTask(user.id, updated, reader)) ?? updated]);
  // Solo se avisa a quienes la edición suma como mencionados (y pueden ver la actividad).
  if (before && textEdit) {
    const people = await mentionablePeople(user);
    const mentions = await notifyMentionsDetailed({
      activity: updated,
      actor: user.actingUser ?? user,
      people,
      workspaceId: user.id,
      before: `${before.subject}\n${before.body}`,
      locale,
    }).catch(() => ({ notified: [], withoutAccess: [] as string[] }));
    return NextResponse.json({ ...activity, ...mentionsNotNotified(mentions.withoutAccess, people) });
  }
  return NextResponse.json(activity);
}

export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!(await canSeeActivity(user.id, params.id, await sessionScope(user)))) return notFound();
  const before = await getActivity(user.id, params.id);
  if (!(await deleteActivity(user.id, params.id, user.actingUser?.email ?? user.email))) return notFound();
  // Una reunión por venir con invitación: los invitados reciben la cancelación.
  const invite = before ? readInvite(before) : null;
  if (before && invite && before.due_at && meetingStart(before.due_at).getTime() > Date.now()) {
    const person = user.actingUser ?? user;
    await sendMeetingInvite(user.id, before, {
      kind: 'cancelled',
      invite,
      organizer: { name: person.name ?? '', email: person.email },
      locale: requestLocale(_req.cookies.get('NEXT_LOCALE')?.value, _req.headers.get('accept-language')),
    }).catch(() => 0);
  }
  return new NextResponse(null, { status: 204 });
}
