import { getTranslations } from 'next-intl/server';
import { realUserId, requireUser } from '@/lib/session';
import { workspaceTeamId } from '@/lib/workspace';
import { sessionScope } from '@/lib/crm-visibility';
import { sessionChatReader } from '@/lib/crm-chat-privacy';
import { getCrmSettings } from '@/lib/crm-currency';
import { canExportCrm } from '@/lib/crm-export-access';
import { channelOutcomes } from '@/lib/crm-calls';
import { getCallForIndex, listCalls, recordingsByActivity, type CallIndexRow } from '@/lib/crm-calls-index';
import { CALL_DIRECTIONS, CALL_PAGE_SIZE, callQuery, parseCallFilter, type CallChannelFilter } from '@/lib/crm-calls-index-shared';
import { MODIFIED_PARAM, SAVED_VIEW_PARAM } from '@/lib/crm-views-shared';
import { listMembers } from '@/lib/teams';
import { parseDbUtc } from '@/lib/utils';
import { getUserTimeZone } from '@/lib/user-tz';
import CrmPager from '@/components/crm/CrmPager';
import ViewTabs from '@/components/crm/ViewTabs';
import { loadListViews } from '@/components/crm/viewTabsData';
import CallsView, { type CallRow } from '@/components/crm/CallsView';

export const dynamic = 'force-dynamic';

interface CallsPageProps {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/**
 * Llamadas como el índice de llamadas de HubSpot (CRM › Llamadas): las
 * llamadas registradas del equipo (las que quien mira puede ver) con pestañas
 * de vistas, filtros por fecha, responsable, resultado, dirección y canal,
 * búsqueda, orden y columnas. El resultado se cambia en la fila.
 */
export default async function CallsPage(props: CallsPageProps) {
  const [searchParams, { locale }] = await Promise.all([props.searchParams, props.params]);
  const user = await requireUser(locale);
  const t = await getTranslations({ locale, namespace: 'crm' });
  const page = Math.max(1, Number(typeof searchParams.page === 'string' ? searchParams.page : '1') || 1);

  const teamId = workspaceTeamId(user);
  const [scope, timeZone, chatReader, views, settings, members] = await Promise.all([
    sessionScope(user),
    getUserTimeZone(),
    sessionChatReader(user, locale),
    loadListViews(user, 'calls', searchParams, new Set(), (k) => t(k as 'callsIndex.title')),
    getCrmSettings(user.id),
    teamId
      ? listMembers(teamId)
      : Promise.resolve([{ user_id: user.id, email: user.email, name: user.name ?? null, role: 'owner', created_at: '' }]),
  ]);
  const filter = parseCallFilter(views.state);
  // Los links llevan siempre la vista activa y "la URL manda": así un filtro de la vista se puede quitar.
  const keep: Record<string, string> = { ...views.keep, [SAVED_VIEW_PARAM]: views.activeKey, [MODIFIED_PARAM]: '1' };
  const now = new Date();
  const ctx = { workspaceId: user.id, personId: realUserId(user), ownerScope: scope, chatReader, timeZone, now };
  // `?call=<id>` (Cmd+K o un link): solo esa llamada, de cualquier canal y fecha, si quien mira la ve.
  const focusId = typeof searchParams.call === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(searchParams.call) ? searchParams.call : null;
  const focused = focusId ? await getCallForIndex(focusId, ctx) : null;
  const list = focusId ? { rows: focused ? [focused] : [], total: focused ? 1 : 0 } : await listCalls(filter, ctx, page, CALL_PAGE_SIZE);
  // La grabación de las llamadas hechas desde el navegador se escucha en la fila (no la de un chat oculto).
  const recordings = await recordingsByActivity(
    user.id,
    list.rows.filter((a) => !a.chat_private).map((a) => a.id),
  );
  const ownerMap = new Map(members.map((m) => [m.user_id, m.name ?? m.email]));

  // Los resultados de cada canal: los del workspace para llamadas y WhatsApp, los fijos para el resto.
  const outcomesFor = (channel: string): string[] => {
    if (channel === '' || channel === 'browser' || channel === 'phone') return settings.callOutcomes;
    if (channel === 'whatsapp') return settings.whatsappOutcomes;
    return [...channelOutcomes(channel)];
  };
  const filterOutcomes = (channel: CallChannelFilter): string[] =>
    channel === 'any'
      ? [...new Set(['phone', 'whatsapp', 'sms', 'linkedin'].flatMap((c) => outcomesFor(c)))]
      : outcomesFor(channel);

  const fmtStart = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone });
  const fmtDay = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone });

  const toRow = (a: CallIndexRow): CallRow => {
    let record: CallRow['record'] = null;
    if (a.contact_id) record = { href: `/app/crm/contacts/${a.contact_id}`, name: a.contact_name ?? a.contact_email ?? '' };
    else if (a.company_id) record = { href: `/app/crm/companies/${a.company_id}`, name: a.company_name ?? '' };
    else if (a.deal_id) record = { href: `/app/crm/deals/${a.deal_id}`, name: a.deal_name ?? '' };
    const extra = [a.contact_id ? a.company_name : null, a.contact_id || a.company_id ? a.deal_name : null].filter(Boolean).join(' · ');
    const channel = a.channel ?? '';
    const ownerId = a.owner_id ?? null;
    return {
      id: a.id,
      subject: a.subject,
      chatPrivate: a.chat_private === 1 || undefined,
      start: fmtStart.format(parseDbUtc(a.starts_at)),
      durationMin: a.duration_min ?? undefined,
      direction: (CALL_DIRECTIONS as readonly string[]).includes(a.direction) ? (a.direction as CallRow['direction']) : '',
      channel: channel === '' || channel === 'browser' ? 'phone' : channel,
      outcome: a.outcome ?? '',
      outcomes: outcomesFor(channel),
      record,
      recordExtra: extra || undefined,
      companyName: a.company_name ?? undefined,
      dealName: a.deal_name ?? undefined,
      created: fmtDay.format(parseDbUtc(a.created_at)),
      ownerName: ownerId ? ownerMap.get(ownerId) ?? '' : '',
      recordingUrl: recordings.has(a.id) ? `/api/crm/voice/calls/${recordings.get(a.id)}/recording` : undefined,
    };
  };

  const pages = Math.max(1, Math.ceil(list.total / CALL_PAGE_SIZE));

  return (
    <div className="app-page ui-page crm-list-page">
      <CallsView
        title={t('callsIndex.title')}
        filter={filter}
        rows={list.rows.map(toRow)}
        members={members.map((m) => ({ value: m.user_id, label: m.name ?? m.email }))}
        outcomes={filterOutcomes(filter.channel)}
        keep={keep}
        state={views.state}
        canExport={canExportCrm(user)}
        focus={focusId ? { found: !!focused } : undefined}
        tabs={
          <ViewTabs
            entity="calls"
            pathname="/app/crm/calls"
            tabs={views.tabs}
            activeKey={views.activeKey}
            defaultKey={views.defaultKey}
            activeExtra={views.activeExtra}
            modified={views.modified}
            state={views.state}
            teams={views.teams}
          />
        }
        pager={
          focusId ? undefined : (
            <CrmPager
              pathname="/app/crm/calls"
              query={{ ...keep, ...callQuery(filter) }}
              page={Math.min(page, pages)}
              pages={pages}
              total={list.total}
              locale={locale}
            />
          )
        }
      />
    </div>
  );
}
