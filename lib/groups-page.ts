/**
 * Groups: lo que cargan las páginas de un chat o grupo (bandeja y detalle).
 * Server-only.
 */
import { getDb } from './db';
import type { SessionUser } from './session';
import {
  getChat,
  getChatRow,
  getNumberRow,
  getSettings,
  listLabels,
  listLidMembers,
  listMembers,
  listMessages,
  listPeople,
  listPropertyDefs,
  listQuickReplies,
} from './groups';
import { PROVIDER_CAPS } from './groups-provider';
import { listPinned, listTeams } from './groups-inbox';
import { isWorkspaceAdmin } from './session';
import { userCanUseApp } from './workspace';
import { canSeeRecord, sessionScope } from './crm-visibility';
import { canSeeChat, groupsViewer, maskChat, maskLidMember, maskMember, maskMessage, type GroupsViewer } from './groups-access';
import { lineLabelText } from './line-label';

/** Quién mira en una página de Groups (acceso por etiqueta y teléfonos ocultos). */
export function pageViewer(user: SessionUser): Promise<GroupsViewer> {
  return groupsViewer(user.id, user.actingUser?.id ?? user.id, user.role);
}

export async function loadChatPage(user: SessionUser, chatId: string) {
  const ws = user.id;
  const viewer = await pageViewer(user);
  if (!(await canSeeChat(viewer, chatId))) return null;
  const [found, rawRow] = await Promise.all([getChat(ws, chatId), getChatRow(ws, chatId)]);
  if (!found || !rawRow) return null;
  // El mismo chat en otras líneas que quien mira ve: sus líneas en el chat y sus mensajes en el hilo.
  const { sameChatIds, withSameChatLines } = await import('./groups-same-chat');
  const raw = await withSameChatLines(ws, viewer, rawRow, found);
  const chatIds = raw.lines?.length ? await sameChatIds(ws, viewer, rawRow) : undefined;
  const chat = maskChat(viewer, raw);
  const db = getDb();
  const [messages, members, lidMembers, people, labels, quickReplies, properties, number, settings, agents, pinned, teams] = await Promise.all([
    listMessages(ws, chatId, { chatIds, hiddenFor: viewer.me }),
    listMembers(ws, chatId),
    // Quienes en el grupo solo se ven por su lid: se mencionan por su nombre (lib/wa-lid-members.ts).
    raw.kind === 'group' ? listLidMembers(ws, chatId).catch(() => []) : Promise.resolve([]),
    listPeople(ws),
    listLabels(ws, viewer),
    listQuickReplies(ws),
    listPropertyDefs(ws),
    getNumberRow(ws, chat.numberId),
    getSettings(ws),
    db.prepare('SELECT id, name FROM agents WHERE user_id = ? ORDER BY name COLLATE NOCASE').all(ws) as Promise<Array<{ id: string; name: string }>>,
    listPinned(ws, chatId),
    listTeams(ws),
  ]);
  // Las personas de las tarjetas de contacto (vCard) en la pantalla: sus fotos, como en WhatsApp.
  const { cardPhones } = await import('./wa-contact-pictures');
  const cards = cardPhones(messages.map((m) => m.contacts)).filter((p) => p !== number?.phone);
  // Grupo: las fotos de perfil de quienes escriben (los de la pantalla primero) y del resto, después de responder.
  if (raw.kind === 'group' && number?.status === 'connected') {
    const { refreshPicturesSoon } = await import('./wa-contact-pictures');
    const { providerFor } = await import('./groups');
    const senders = messages.filter((m) => m.direction === 'in' && m.senderPhone).map((m) => m.senderPhone).reverse();
    const phones = [...cards, ...senders, ...members.map((m) => m.phone)].filter((p) => p !== number.phone);
    await refreshPicturesSoon({ app: 'lines', accountId: number.id, userId: number.user_id }, () => providerFor(number), phones).catch(() => null);
  }
  // 1:1: la foto de la persona si todavía no hay o venció (antes solo llegaba con la importación o el repaso diario).
  if (raw.kind === 'dm' && number?.status === 'connected') {
    const { dmPerson, refreshDmPictureSoon } = await import('./wa-contact-pictures');
    const { getChatRow, providerFor } = await import('./groups');
    const row = await getChatRow(ws, chatId);
    if (row) {
      await refreshDmPictureSoon({ app: 'lines', accountId: number.id, userId: number.user_id }, () => providerFor(number), dmPerson(row.phone, row.provider_chat_id), {
        // Avisa a las pantallas abiertas (la lista y el chat la muestran sin recargar). Solo ids.
        onChange: () =>
          db.prepare("INSERT INTO wa_live_events (app, scope_id, chat_id, number_id) VALUES ('lines', ?, ?, ?)").run(row.user_id, row.id, row.number_id),
        alsoPhones: cards,
      }).catch(() => null);
    }
  }
  // El CRM en los detalles, solo con la app CRM abierta para quien mira (Apps del workspace y sus apps).
  // Sin ella no se lee ni se manda nada del CRM; los vínculos del chat quedan como están.
  const crmOn = userCanUseApp(user, 'crm');
  // Con la visibilidad del CRM de quien mira: un contacto o una empresa que no ve no se nombra (ni su id).
  const crmScope = crmOn ? await sessionScope(user) : null;
  const seen = async (table: 'crm_contacts' | 'crm_companies', id: string | null) => !!id && (await canSeeRecord(ws, table, id, crmScope));
  const contactSeen = crmOn && (await seen('crm_contacts', chat.crmContactId));
  const companySeen = crmOn && (await seen('crm_companies', chat.crmCompanyId));
  const contact = contactSeen && chat.crmContactId
    ? ((await db
        .prepare("SELECT id, TRIM(first_name || ' ' || last_name) AS name, email FROM crm_contacts WHERE id = ? AND user_id = ?")
        .get(chat.crmContactId, ws)) as { id: string; name: string; email: string } | undefined)
    : undefined;
  const company = companySeen && chat.crmCompanyId
    ? ((await db.prepare('SELECT id, name FROM crm_companies WHERE id = ? AND user_id = ?').get(chat.crmCompanyId, ws)) as
        | { id: string; name: string }
        | undefined)
    : undefined;
  return {
    chat: { ...chat, crmContactId: contactSeen ? chat.crmContactId : null, crmCompanyId: companySeen ? chat.crmCompanyId : null },
    messages: messages.map((m) => maskMessage(viewer, m)),
    members: members.map((m) => maskMember(viewer, m, chat.id)),
    lidMembers: lidMembers.map((m) => maskLidMember(viewer, m)),
    people,
    labels: labels.map((l) => ({ id: l.id, name: l.name, color: l.color })),
    quickReplies,
    properties,
    agents,
    crm: crmOn
      ? {
          contact: contact ? { id: contact.id, name: contact.name || contact.email } : null,
          company: company ? { id: company.id, name: company.name } : null,
        }
      : null,
    me: user.actingUser?.id ?? user.id,
    isAdmin: isWorkspaceAdmin(user),
    pinned: pinned.map((m) => maskMessage(viewer, m)),
    teams: teams.map((t) => ({ id: t.id, name: t.name })),
    // Como en el selector de líneas (lib/line-label.ts): el nombre propio con sus últimos dígitos, o el teléfono.
    numberName: number ? lineLabelText(number, undefined, { mask: viewer.mask }) : '',
    numberConnected: number ? number.status === 'connected' : false,
    caps: number ? PROVIDER_CAPS[number.provider] : PROVIDER_CAPS.cloud,
    sample: number?.provider === 'sample',
    ticketEmoji: settings.ticketEmoji,
  };
}
