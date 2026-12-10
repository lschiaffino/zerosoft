import { getTranslations } from 'next-intl/server';
import { realUserId, requireUser } from '@/lib/session';
import { workspaceTeamId } from '@/lib/workspace';
import { sessionScope } from '@/lib/crm-visibility';
import { sessionChatReader } from '@/lib/crm-chat-privacy';
import { listMeetings, listMeetingsInWeek, type MeetingIndexRow } from '@/lib/crm-meetings-index';
import {
  MEETING_OUTCOMES,
  MEETING_PAGE_SIZE,
  MEETING_WEEK_LIMIT,
  addDays,
  buildWeek,
  localDay,
  meetingQuery,
  mondayOf,
  parseMeetingFilter,
  type MeetingOutcome,
} from '@/lib/crm-meetings-shared';
import { listMembers } from '@/lib/teams';
import { parseDbUtc } from '@/lib/utils';
import { getUserTimeZone } from '@/lib/user-tz';
import CrmPager from '@/components/crm/CrmPager';
import MeetingsView, { type MeetingRow, type MeetingWeekDay } from '@/components/crm/MeetingsView';

export const dynamic = 'force-dynamic';

interface MeetingsPageProps {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/**
 * Reuniones como el índice de reuniones de HubSpot: las del equipo (las que
 * quien mira puede ver), en lista con pestañas de fechas o en una semana de
 * calendario, con filtros por responsable, resultado y texto. El resultado se
 * cambia en la fila y una reunión se registra sin salir de la página.
 */
export default async function MeetingsPage(props: MeetingsPageProps) {
  const [searchParams, { locale }] = await Promise.all([props.searchParams, props.params]);
  const user = await requireUser(locale);
  const t = await getTranslations({ locale, namespace: 'crm' });
  const filter = parseMeetingFilter(searchParams);
  const page = Math.max(1, Number(typeof searchParams.page === 'string' ? searchParams.page : '1') || 1);

  const [scope, timeZone, chatReader] = await Promise.all([sessionScope(user), getUserTimeZone(), sessionChatReader(user, locale)]);
  const now = new Date();
  const ctx = { workspaceId: user.id, personId: realUserId(user), ownerScope: scope, chatReader, timeZone, now };
  const teamId = workspaceTeamId(user);
  const monday = filter.week ?? mondayOf(localDay(timeZone, now));

  const [members, list, week] = await Promise.all([
    teamId
      ? listMembers(teamId)
      : Promise.resolve([{ user_id: user.id, email: user.email, name: user.name ?? null, role: 'owner', created_at: '' }]),
    filter.view === 'list' ? listMeetings(filter, ctx, page, MEETING_PAGE_SIZE) : Promise.resolve(null),
    filter.view === 'calendar' ? listMeetingsInWeek(filter, ctx, monday) : Promise.resolve(null),
  ]);
  const ownerMap = new Map(members.map((m) => [m.user_id, m.name ?? m.email]));

  const fmtStart = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone });
  const fmtTime = new Intl.DateTimeFormat(locale, { timeStyle: 'short', timeZone });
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
      durationMin: a.duration_min ?? undefined,
      past: (end ?? start).getTime() < nowMs,
      outcome: (MEETING_OUTCOMES as readonly string[]).includes(a.outcome) ? (a.outcome as MeetingOutcome) : '',
      record,
      recordExtra: extra || undefined,
      ownerName: ownerId ? ownerMap.get(ownerId) ?? '' : '',
    };
  };

  let rows: MeetingRow[] = [];
  let total = 0;
  let weekDays: MeetingWeekDay[] | null = null;
  if (list) {
    rows = list.rows.map(toRow);
    total = list.total;
  }
  if (week) {
    const fmtWeekday = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' });
    const fmtDayNum = new Intl.DateTimeFormat(locale, { day: 'numeric', timeZone: 'UTC' });
    const fmtLong = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
    weekDays = buildWeek(monday, week.rows, (r) => r.starts_at, timeZone, now).map((d) => {
      const date = new Date(`${d.day}T00:00:00Z`);
      return {
        day: d.day,
        weekday: fmtWeekday.format(date),
        dayNum: fmtDayNum.format(date),
        longLabel: fmtLong.format(date),
        isToday: d.isToday,
        items: d.items.map(toRow),
      };
    });
    total = week.rows.length;
  }

  const fmtRange = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const weekLabel = fmtRange.formatRange(new Date(`${monday}T00:00:00Z`), new Date(`${addDays(monday, 6)}T00:00:00Z`));
  const thisMonday = mondayOf(localDay(timeZone, now));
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
        week={
          weekDays
            ? {
                days: weekDays,
                label: weekLabel,
                monday,
                prev: addDays(monday, -7),
                next: addDays(monday, 7),
                isCurrent: monday === thisMonday,
                truncated: week?.truncated ? MEETING_WEEK_LIMIT : undefined,
              }
            : null
        }
        pager={
          filter.view === 'list' ? (
            <CrmPager
              pathname="/app/crm/meetings"
              query={meetingQuery(filter)}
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
