import { getTranslations } from 'next-intl/server';
import { realUserId, requireUser } from '@/lib/session';
import { canExportCrm } from '@/lib/crm-export-access';
import { workspaceTeamId } from '@/lib/workspace';
import { sessionScope } from '@/lib/crm-visibility';
import { sessionChatReader } from '@/lib/crm-chat-privacy';
import { listMeetings, listMeetingsForExport, listMeetingsInDays, type MeetingIndexRow } from '@/lib/crm-meetings-index';
import {
  MEETING_CALENDAR_LIMIT,
  MEETING_LAYOUT_PARAMS,
  MEETING_OUTCOMES,
  MEETING_PAGE_SIZE,
  addDays,
  buildDays,
  calendarWindow,
  meetingQuery,
  parseMeetingFilter,
  spanQuery,
  type MeetingOutcome,
} from '@/lib/crm-meetings-shared';
import { isDefaultViewKey, MODIFIED_PARAM, SAVED_VIEW_PARAM } from '@/lib/crm-views-shared';
import { listMembers } from '@/lib/teams';
import { parseDbUtc } from '@/lib/utils';
import { getUserTimeZone } from '@/lib/user-tz';
import CrmPager from '@/components/crm/CrmPager';
import ViewTabs from '@/components/crm/ViewTabs';
import { loadListViews } from '@/components/crm/viewTabsData';
import MeetingsView, { type MeetingCalendar, type MeetingRow, type MeetingWeekDay } from '@/components/crm/MeetingsView';

export const dynamic = 'force-dynamic';

interface MeetingsPageProps {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/**
 * Reuniones como el índice de reuniones de HubSpot: las del equipo (las que
 * quien mira puede ver), en lista con pestañas de vistas (las de fechas y las
 * guardadas) o en un calendario
 * de día, semana o mes, con filtros por responsable, resultado y texto. El resultado se
 * cambia en la fila y una reunión se registra sin salir de la página.
 */
export default async function MeetingsPage(props: MeetingsPageProps) {
  const [rawParams, { locale }] = await Promise.all([props.searchParams, props.params]);
  const user = await requireUser(locale);
  const t = await getTranslations({ locale, namespace: 'crm' });

  // Links de antes (?range=past): abren la pestaña de esa vista.
  const searchParams = { ...rawParams };
  if (!searchParams[SAVED_VIEW_PARAM] && typeof searchParams.range === 'string' && isDefaultViewKey('meetings', searchParams.range)) {
    searchParams[SAVED_VIEW_PARAM] = searchParams.range;
  }
  const page = Math.max(1, Number(typeof searchParams.page === 'string' ? searchParams.page : '1') || 1);

  const [scope, timeZone, chatReader, views] = await Promise.all([
    sessionScope(user),
    getUserTimeZone(),
    sessionChatReader(user, locale),
    loadListViews(user, 'meetings', searchParams, new Set(), (k) => t(k as 'meetingsIndex.title')),
  ]);
  // La vista aporta fechas, filtros y orden; la lista o el calendario y su período vienen de la URL.
  const layout: Record<string, string> = {};
  for (const k of MEETING_LAYOUT_PARAMS) {
    const v = searchParams[k];
    if (typeof v === 'string') layout[k] = v;
  }
  const filter = parseMeetingFilter({ ...layout, ...views.state });
  // Los links llevan siempre la vista activa y "la URL manda": así un filtro de la vista se puede quitar.
  // Las columnas elegidas (de la vista o de la URL) también viajan en los links.
  const keep: Record<string, string> = { ...views.keep, [SAVED_VIEW_PARAM]: views.activeKey, [MODIFIED_PARAM]: '1' };
  const now = new Date();
  const ctx = { workspaceId: user.id, personId: realUserId(user), ownerScope: scope, chatReader, timeZone, now };
  const teamId = workspaceTeamId(user);
  const win = calendarWindow(filter, timeZone, now);

  // `?meeting=<id>` (Cmd+K o un link): abre esa reunión para editarla, aunque no esté en la página.
  const focusId = typeof searchParams.meeting === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(searchParams.meeting) ? searchParams.meeting : null;
  const [members, list, week, focusRows] = await Promise.all([
    teamId
      ? listMembers(teamId)
      : Promise.resolve([{ user_id: user.id, email: user.email, name: user.name ?? null, role: 'owner', created_at: '' }]),
    filter.view === 'list' ? listMeetings(filter, ctx, page, MEETING_PAGE_SIZE) : Promise.resolve(null),
    filter.view === 'calendar' ? listMeetingsInDays(filter, ctx, win.from, win.days) : Promise.resolve(null),
    focusId ? listMeetingsForExport(parseMeetingFilter({ range: 'all' }), ctx, 1, [focusId]).then((r) => r.rows) : Promise.resolve([] as MeetingIndexRow[]),
  ]);
  const ownerMap = new Map(members.map((m) => [m.user_id, m.name ?? m.email]));

  const fmtStart = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone });
  const fmtTime = new Intl.DateTimeFormat(locale, { timeStyle: 'short', timeZone });
  const fmtDay = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone });
  const fmtTimeShort = new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit', timeZone });
  const nowMs = now.getTime();

  const toRow = (a: MeetingIndexRow): MeetingRow => {
    const start = parseDbUtc(a.starts_at);
    const end = a.duration_min ? new Date(start.getTime() + a.duration_min * 60_000) : null;
    let record: MeetingRow['record'] = null;
    if (a.contact_id) record = { href: `/app/crm/contacts/${a.contact_id}`, name: a.contact_name ?? a.contact_email ?? '' };
    else if (a.company_id) record = { href: `/app/crm/companies/${a.company_id}`, name: a.company_name ?? '' };
    else if (a.deal_id) record = { href: `/app/crm/deals/${a.deal_id}`, name: a.deal_name ?? '' };
    // Lo que acompaña al registro principal: la empresa del contacto o el deal.
    const extra = [a.contact_id ? a.company_name : null, a.contact_id || a.company_id ? a.deal_name : null].filter(Boolean).join(' · ');
    const ownerId = a.owner_id ?? null;
    return {
      id: a.id,
      subject: a.subject,
      chatPrivate: a.chat_private === 1 || undefined,
      start: fmtStart.format(start),
      time: end ? fmtTime.formatRange(start, end) : fmtTime.format(start),
      startTime: fmtTimeShort.format(start),
      durationMin: a.duration_min ?? undefined,
      past: (end ?? start).getTime() < nowMs,
      outcome: (MEETING_OUTCOMES as readonly string[]).includes(a.outcome) ? (a.outcome as MeetingOutcome) : '',
      record,
      recordExtra: extra || undefined,
      companyName: a.company_name ?? undefined,
      dealName: a.deal_name ?? undefined,
      created: fmtDay.format(parseDbUtc(a.created_at)),
      ownerName: ownerId ? ownerMap.get(ownerId) ?? '' : '',
      ownerId: ownerId ?? undefined,
      startIso: start.toISOString(),
    };
  };

  let rows: MeetingRow[] = [];
  let total = 0;
  let calendar: MeetingCalendar | null = null;
  if (list) {
    rows = list.rows.map(toRow);
    total = list.total;
  }
  if (week) {
    const fmtWeekday = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' });
    const fmtDayNum = new Intl.DateTimeFormat(locale, { day: 'numeric', timeZone: 'UTC' });
    const fmtLong = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
    const utc = (day: string) => new Date(`${day}T00:00:00Z`);
    const days: MeetingWeekDay[] = buildDays(win.from, win.days, week.rows, (r) => r.starts_at, timeZone, now).map((d) => ({
      day: d.day,
      weekday: fmtWeekday.format(utc(d.day)),
      dayNum: fmtDayNum.format(utc(d.day)),
      longLabel: fmtLong.format(utc(d.day)),
      isToday: d.isToday,
      outside: win.month ? d.day.slice(0, 7) !== win.month : undefined,
      items: d.items.map(toRow),
    }));
    total = week.rows.length;
    let label: string;
    if (win.span === 'day') {
      label = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(utc(win.from));
    } else if (win.span === 'month') {
      label = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(utc(`${win.month}-01`));
    } else {
      const fmtRange = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
      label = fmtRange.formatRange(utc(win.from), utc(addDays(win.from, 6)));
    }
    calendar = {
      span: win.span,
      days,
      label,
      prev: win.prev,
      next: win.next,
      // "Hoy", "Esta semana", "Este mes": sin fecha en la URL ('' quita el param; undefined no llega al cliente).
      current: { day: '', week: '', month: '' },
      spans: {
        day: spanQuery('day', win.focus),
        week: spanQuery('week', win.focus),
        month: spanQuery('month', win.focus),
      },
      isCurrent: win.isCurrent,
      truncated: week.truncated ? MEETING_CALENDAR_LIMIT : undefined,
    };
  }

  const pages = Math.max(1, Math.ceil(total / MEETING_PAGE_SIZE));
  const memberOptions = members.map((m) => ({ value: m.user_id, label: m.name ?? m.email }));

  return (
    <div className="app-page ui-page crm-list-page">
      <MeetingsView
        title={t('meetingsIndex.title')}
        filter={filter}
        rows={rows}
        total={total}
        members={memberOptions}
        calendar={calendar}
        keep={keep}
        state={views.state}
        canExport={canExportCrm(user)}
        tabs={
          <ViewTabs
            entity="meetings"
            pathname="/app/crm/meetings"
            tabs={views.tabs}
            activeKey={views.activeKey}
            defaultKey={views.defaultKey}
            activeExtra={views.activeExtra}
            modified={views.modified}
            state={views.state}
            teams={views.teams}
          />
        }
        focus={focusRows[0] ? toRow(focusRows[0]) : null}
        pager={
          filter.view === 'list' ? (
            <CrmPager
              pathname="/app/crm/meetings"
              query={{ ...keep, ...meetingQuery(filter) }}
              page={Math.min(page, pages)}
              pages={pages}
              total={total}
              locale={locale}
            />
          ) : null
        }
      />
    </div>
  );
}
