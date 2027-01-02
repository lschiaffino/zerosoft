import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { redirect } from '@/i18n/navigation';
import { chatLockOpen } from '@/lib/chat-lock-http';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { realUserId, requireUser } from '@/lib/session';
import { accountDto, inboxCounts, listAccounts, listFolders, listSnippets, listThreadsPage } from '@/lib/inbox/core';
import { gmailAvailable } from '@/lib/inbox/gmail';
import { outlookAvailable } from '@/lib/inbox/outlook';
import { isInboxView, type InboxView } from '@/lib/inbox/types';
import { whatsappAvailable } from '@/lib/inbox/whatsapp';
import InboxApp from '@/components/inbox/InboxApp';
import InboxSettings from '@/components/inbox/InboxSettings';
import InboxAnalytics from '@/components/inbox/InboxAnalytics';
import FleetChats from '@/components/fleet/FleetChats';
import { mirrorSummary } from '@/lib/fleet/link';
import { userCanUseApp } from '@/lib/workspace';
import { fleetActorOf } from '@/lib/fleet/api';
import { feedCursor } from '@/lib/fleet/core';
import { listMessages, listSessions, markRead } from '@/lib/fleet/sessions';
import InboxContacts from '@/components/inbox/InboxContacts';
import InboxStatus from '@/components/inbox/InboxStatus';
import InboxShared from '@/components/inbox/InboxShared';
import { loadInternalSet } from '@/lib/internal-contacts';
import { roleAtLeast } from '@/lib/teams';
import { briefCardOn, inboxBriefPayload, pageBriefDay } from '@/lib/daily-brief';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ locale: string; zs?: string[] }>; searchParams: Promise<Record<string, string | undefined>> };

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { locale, zs = [] } = await props.params;
  const t = await getTranslations({ locale, namespace: 'inbox' });
  const title = zs[0] === 'settings' ? t('settings.title') : zs[0] === 'analytics' ? t('analytics.title') : zs[0] === 'contacts' ? t('nav.contacts') : zs[0] === 'status' ? t('nav.status') : zs[0] === 'shared' ? t('nav.shared') : zs[0] === 'v' && isInboxView(zs[1]) ? t(`views.${zs[1]}`) : t('views.inbox');
  return { title: `${title} · Inbox` };
}

/**
 * Inbox en una sola ruta: /app/inbox (?t=<chat>&new=1), /app/inbox/v/<vista>,
 * /app/inbox/f/<carpeta>, /app/inbox/analytics, /app/inbox/contacts, /app/inbox/status y /app/inbox/settings. Todo es de la persona de la
 * sesión (su id real), sin importar el workspace activo.
 *
 * Esta página arma la primera pantalla. Después, pasar de una vista o carpeta
 * a otra no vuelve acá: InboxApp lee la vista de la URL y solo cambia la
 * lista (components/inbox/nav.ts), por eso no lleva `key`.
 */
export default async function InboxPage(props: Props) {
  const { locale, zs = [] } = await props.params;
  const sp = await props.searchParams;
  setRequestLocale(locale);
  const user = await requireUser(locale);
  const owner = realUserId(user);
  const [section, id] = zs;
  // Analítica: solo las filas de la persona (su id real); no carga la bandeja.
  if (section === 'analytics') return <InboxAnalytics locale={locale} owner={owner} workspace={user.id} search={{ days: sp.days, from: sp.from, to: sp.to }} />;
  // Contactos: las personas de tus WhatsApp, una vez cada una (lib/inbox/contacts.ts).
  if (section === 'contacts') return <InboxContacts locale={locale} owner={owner} />;
  // Estados: las historias de 24 h de los contactos de tus WhatsApp (lib/wa-statuses.ts).
  if (section === 'status') return <InboxStatus locale={locale} owner={owner} />;
  // Compartidos conmigo: hilos que compañeros del workspace compartieron con la persona (lib/inbox/team.ts).
  if (section === 'shared') {
    const { sharedWithMe } = await import('@/lib/inbox/team');
    return <InboxShared initial={await sharedWithMe(owner)} openId={id ?? null} />;
  }
  // Fleet: los chats con los agentes dentro de Inbox (la fila "Agentes" de la bandeja).
  if (section === 'agents') {
    if (!userCanUseApp(user, 'fleet') || user.role === 'guest') notFound();
    const actor = fleetActorOf(user);
    const cursor = await feedCursor(actor);
    if (id) await markRead(actor, id).catch(() => notFound());
    const [sessions, archived, messages] = await Promise.all([listSessions(actor), listSessions(actor, { archived: true }), id ? listMessages(actor, id).catch(() => null) : Promise.resolve(null)]);
    if (id && !messages) notFound();
    return (
      <div className="flt-embed">
        <FleetChats sessions={sessions} archived={archived} activeId={id ?? null} initialMessages={messages} cursor={cursor} base="/app/inbox/agents" realtimeMode={process.env.FLEET_REALTIME === 'poll' ? 'poll' : 'sse'} />
      </div>
    );
  }
  // Quién es interno lo marca el workspace activo (lib/internal-contacts.ts): fuera de "Por responder" y con su vista.
  const internal = await loadInternalSet(user.id, { inboxOwner: owner });
  const [accounts, folders, counts, snippets, agents, tf] = await Promise.all([
    listAccounts(owner),
    listFolders(owner),
    inboxCounts(owner, new Date(), internal),
    // Los propios y los que compartió el equipo del workspace activo.
    listSnippets(owner, user.id),
    mirrorSummary(user, 'inbox'),
    getTranslations({ locale, namespace: 'fleet' }),
  ]);
  const state = { accounts: accounts.map(accountDto), folders, counts, snippets, available: { whatsapp: whatsappAvailable(), gmail: gmailAvailable(), outlook: outlookAvailable() } };

  let view: InboxView = 'inbox';
  let folder: (typeof folders)[number] | null = null;
  switch (section) {
    case undefined:
      break;
    case 'settings':
      return <InboxSettings initial={state} gmailResult={sp.gmail ?? null} outlookResult={sp.outlook ?? null} canManageInternal={roleAtLeast(user.role, 'admin')} openProfile={sp.profile ?? null} />;
    case 'v':
      if (!isInboxView(id)) notFound();
      // "Chats bloqueados" se ve solo con la carpeta abierta con el PIN en este navegador (lib/chat-lock.ts): si no,
      // la bandeja (desde ahí la fila pide el PIN).
      if (id === 'locked' && !(await chatLockOpen(owner))) redirect({ href: '/app/inbox', locale });
      view = id;
      break;
    case 'f':
      folder = folders.find((f) => f.id === id) ?? null;
      if (!folder) notFound();
      break;
    default:
      notFound();
  }
  // La primera página; el resto se pide al bajar en la lista. En la bandeja, el resumen del día viene con ella:
  // así la tarjeta ya está al pintar y no corre la lista cuando llega (lib/daily-brief.ts). Arranca apagada: sin
  // prenderla en Ajustes no se arma ni se pide.
  const briefCard = await briefCardOn(owner);
  const [first, initialBrief] = await Promise.all([
    listThreadsPage(owner, { view, folderId: folder?.id, limit: 60, cursor: '', internal }),
    briefCard && view === 'inbox' && !folder ? pageBriefDay(owner).then(({ day, start }) => inboxBriefPayload(owner, day, new Date(), internal, start)) : Promise.resolve(null),
  ]);
  const openId = typeof sp.t === 'string' && /^ibt_[a-f0-9]{20}$/.test(sp.t) ? sp.t : null;
  return (
    <InboxApp
      view={view}
      folder={folder}
      initialThreads={first.threads}
      initialNext={first.next}
      initialPinned={first.pinned}
      initialState={state}
      initialBrief={initialBrief}
      briefEnabled={briefCard}
      initialOpenId={openId}
      initialFocusId={openId && typeof sp.m === 'string' && /^ibm_[a-f0-9]{8,40}$/.test(sp.m) ? sp.m : null}
      composeOnLoad={sp.new === '1'}
      meImage={user.image ?? ''}
      agentsRow={agents ? { href: '/app/inbox/agents', label: tf('mirror.row'), unread: agents.unread, waiting: agents.waiting, waitingLabel: tf('mirror.waiting', { n: agents.waiting }) } : null}
      me={owner}
    />
  );
}
