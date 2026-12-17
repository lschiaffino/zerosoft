import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { realUserId, requireUser } from '@/lib/session';
import { workspaceTeamId } from '@/lib/workspace';
import { sessionScope } from '@/lib/crm-visibility';
import { sessionChatReader } from '@/lib/crm-chat-privacy';
import { listMeetings } from '@/lib/crm-meetings-index';
import { parseMeetingFilter } from '@/lib/crm-meetings-shared';
import { countQueueTasks, listQueueTasks } from '@/lib/crm-work-queue';
import { listLeads } from '@/lib/crm-leads';
import { BUYER_FEED_DAYS, clickedHost, listBuyerActivity } from '@/lib/crm-workspace';
import { listMembers, type TeamMemberInfo } from '@/lib/teams';
import { parseDbUtc } from '@/lib/utils';
import { getUserTimeZone } from '@/lib/user-tz';
import PageHeader from '@/components/ui/PageHeader';
import WorkspaceOwnerPicker from '@/components/crm/WorkspaceOwnerPicker';

export const dynamic = 'force-dynamic';

const LIST_SIZE = 8;

interface WorkspacePageProps {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/**
 * CRM › Espacio de ventas (como el Sales Workspace de HubSpot): el día de un
 * vendedor en una página. Reuniones de hoy, tareas vencidas y de hoy (con el
 * botón para arrancar la cola), leads abiertos y lo que hicieron los
 * compradores (aperturas y clicks de sus emails). Por defecto es el de quien
 * mira; en un equipo se puede mirar el de otra persona (con el alcance propio).
 */
export default async function CrmWorkspacePage(props: WorkspacePageProps) {
  const [{ locale }, sp] = await Promise.all([props.params, props.searchParams]);
  const user = await requireUser(locale);
  const t = await getTranslations({ locale, namespace: 'crm.workspace' });
  const me = realUserId(user);
  const teamId = workspaceTeamId(user);

  const [scope, timeZone, chatReader, members] = await Promise.all([
    sessionScope(user),
    getUserTimeZone(),
    sessionChatReader(user, locale),
    teamId ? listMembers(teamId) : Promise.resolve([{ user_id: me, email: user.email, name: user.name ?? null, role: 'owner', created_at: '' }] as TeamMemberInfo[]),
  ]);
  const asked = typeof sp.owner === 'string' ? sp.owner : '';
  const owner = members.some((m) => m.user_id === asked) ? asked : me;
  const ownerName = (id: string) => {
    const m = members.find((x) => x.user_id === id);
    return m ? m.name || m.email : '';
  };
  const now = new Date();
  const meetingCtx = { workspaceId: user.id, personId: me, ownerScope: scope, chatReader, timeZone, now };

  const [meetings, tasks, tasksDue, leads, feed] = await Promise.all([
    listMeetings({ ...parseMeetingFilter({ range: 'today', sort: 'start' }), owner }, meetingCtx, 1, LIST_SIZE),
    listQueueTasks(user.id, { ownerId: owner, scope: 'due', timeZone, ownerScope: scope, chatReader, now, limit: LIST_SIZE }),
    countQueueTasks(user.id, { ownerId: owner, timeZone, ownerScope: scope, now }),
    listLeads(user.id, { owner, status: 'open', ownerScope: scope, sort: 'last_activity', pageSize: LIST_SIZE }),
    listBuyerActivity(user.id, { ownerId: owner, ownerScope: scope, now }),
  ]);

  const fmtTime = new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit', timeZone });
  const fmtDay = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone });
  const fmtShortDay = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', timeZone });
  const fmtWhen = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone });
  const todayKey = fmtDay.format(now);
  /** Hoy: la hora; otro día: el día corto. La fecha y hora enteras van en el title. */
  const when = (iso: string) => {
    const d = parseDbUtc(iso);
    return { text: fmtDay.format(d) === todayKey ? fmtTime.format(d) : fmtShortDay.format(d), full: fmtWhen.format(d) };
  };
  const mine = owner === me;

  return (
    <div className="ui-page crm-ws-page">
      <PageHeader
        title={t('title')}
        description={mine ? t('descriptionMine') : t('descriptionOf', { name: ownerName(owner) })}
        actions={
          members.length > 1 ? (
            <WorkspaceOwnerPicker
              label={t('ownerLabel')}
              value={owner}
              self={me}
              options={[...members]
                .sort((a, b) => Number(b.user_id === me) - Number(a.user_id === me))
                .map((m) => ({ id: m.user_id, label: m.user_id === me ? t('me') : m.name || m.email }))}
            />
          ) : undefined
        }
      />

      <div className="stat-cards crm-ws-stats" data-testid="crm-ws-stats">
        <Link href={{ pathname: '/app/crm/meetings', query: { range: 'today', owner } }} className="panel stat-card crm-ws-stat" data-testid="crm-ws-stat-meetings">
          <span className="stat-num">{meetings.total}</span>
          <span className="stat-label">{t('stats.meetings')}</span>
        </Link>
        <Link href={{ pathname: '/app/crm/tasks/queue', query: { scope: 'due', owner } }} className="panel stat-card crm-ws-stat" data-testid="crm-ws-stat-tasks">
          <span className="stat-num">{tasksDue}</span>
          <span className="stat-label">{t('stats.tasks')}</span>
        </Link>
        <Link href={{ pathname: '/app/crm/leads', query: { owner, status: 'open' } }} className="panel stat-card crm-ws-stat" data-testid="crm-ws-stat-leads">
          <span className="stat-num">{leads.total}</span>
          <span className="stat-label">{t('stats.leads')}</span>
        </Link>
        <a href="#crm-ws-feed" className="panel stat-card crm-ws-stat" data-testid="crm-ws-stat-feed">
          <span className="stat-num">{feed.total}</span>
          <span className="stat-label">{t('stats.feed', { days: BUYER_FEED_DAYS })}</span>
        </a>
      </div>

      <div className="overview-grid crm-ws-grid">
        <section className="panel crm-ws-panel" aria-labelledby="crm-ws-schedule" data-testid="crm-ws-schedule">
          <div className="panel-head">
            <h2 className="section-label" id="crm-ws-schedule">
              {t('schedule.title')}
            </h2>
            <Link href={{ pathname: '/app/crm/meetings', query: { range: 'today', owner } }} className="mono panel-more">
              {t('schedule.all')} →
            </Link>
          </div>
          {meetings.rows.length === 0 ? (
            <p className="muted crm-ws-empty" data-testid="crm-ws-schedule-empty">
              {t('schedule.empty')}
            </p>
          ) : (
            <ul className="recent-list">
              {meetings.rows.map((m) => {
                const record = m.contact_id
                  ? { href: `/app/crm/contacts/${m.contact_id}`, name: m.contact_name ?? m.contact_email ?? '' }
                  : m.company_id
                    ? { href: `/app/crm/companies/${m.company_id}`, name: m.company_name ?? '' }
                    : m.deal_id
                      ? { href: `/app/crm/deals/${m.deal_id}`, name: m.deal_name ?? '' }
                      : null;
                return (
                  <li key={m.id} className="crm-ws-row" data-testid="crm-ws-meeting">
                    <span className="mono crm-ws-time">{fmtTime.format(parseDbUtc(m.starts_at))}</span>
                    <span className="crm-ws-main">
                      <Link href={{ pathname: '/app/crm/meetings', query: { meeting: m.id } }} className="crm-ws-name">
                        {m.chat_private ? t('privateChat') : m.subject || t('schedule.untitled')}
                      </Link>
                      {record && (
                        <Link href={record.href} className="muted crm-ws-meta">
                          {record.name}
                        </Link>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="panel crm-ws-panel" aria-labelledby="crm-ws-tasks" data-testid="crm-ws-tasks">
          <div className="panel-head">
            <h2 className="section-label" id="crm-ws-tasks">
              {t('tasks.title')}
            </h2>
            <Link href={{ pathname: '/app/crm/tasks', query: { owner: mine ? 'me' : owner } }} className="mono panel-more">
              {t('tasks.all')} →
            </Link>
          </div>
          {tasks.length === 0 ? (
            <p className="muted crm-ws-empty" data-testid="crm-ws-tasks-empty">
              {t('tasks.empty')}
            </p>
          ) : (
            <>
              <ul className="recent-list">
                {tasks.map((task) => {
                  const record = task.contact
                    ? { href: `/app/crm/contacts/${task.contact.id}`, name: task.contact.name || task.contact.email }
                    : task.company
                      ? { href: `/app/crm/companies/${task.company.id}`, name: task.company.name }
                      : task.deal
                        ? { href: `/app/crm/deals/${task.deal.id}`, name: task.deal.name }
                        : null;
                  return (
                    <li key={task.id} className="crm-ws-row" data-testid="crm-ws-task" data-overdue={task.overdue ? 'true' : 'false'}>
                      <span className={`mono crm-ws-time${task.overdue ? ' crm-ws-overdue' : ''}`}>
                        {task.overdue ? t('tasks.overdue') : task.due_at ? fmtTime.format(parseDbUtc(task.due_at)) : ''}
                      </span>
                      <span className="crm-ws-main">
                        <Link href={`/app/crm/tasks/${task.id}`} className="crm-ws-name">
                          {task.subject || t('tasks.untitled')}
                        </Link>
                        {record && (
                          <Link href={record.href} className="muted crm-ws-meta">
                            {record.name}
                          </Link>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
              <div className="crm-ws-foot">
                <Link
                  href={{ pathname: '/app/crm/tasks/queue', query: { scope: 'due', owner } }}
                  className="btn btn-small btn-primary"
                  data-testid="crm-ws-start-queue"
                >
                  {t('tasks.start', { count: tasksDue })}
                </Link>
              </div>
            </>
          )}
        </section>

        <section className="panel crm-ws-panel" id="crm-ws-feed" aria-labelledby="crm-ws-feed-title" data-testid="crm-ws-feed">
          <div className="panel-head">
            <h2 className="section-label" id="crm-ws-feed-title">
              {t('feed.title')}
            </h2>
          </div>
          {feed.rows.length === 0 ? (
            <p className="muted crm-ws-empty" data-testid="crm-ws-feed-empty">
              {t('feed.empty', { days: BUYER_FEED_DAYS })}
            </p>
          ) : (
            <ul className="recent-list">
              {feed.rows.map((ev) => {
                const who = ev.contact_name || ev.contact_email || t('feed.someone');
                const subject = ev.subject || t('feed.noSubject');
                const title = {
                  open: () => t('feed.opened', { who }),
                  click: () => t('feed.clicked', { who }),
                  form: () => t('feed.submitted', { who }),
                  document: () => t('feed.viewed', { who }),
                }[ev.kind]();
                return (
                  <li key={ev.id} className="crm-ws-row" data-testid="crm-ws-feed-row" data-kind={ev.kind}>
                    <time className="mono crm-ws-time" title={when(ev.created_at).full}>
                      {when(ev.created_at).text}
                    </time>
                    <span className="crm-ws-main">
                      <Link href={`/app/crm/contacts/${ev.contact_id}`} className="crm-ws-name">
                        {title}
                      </Link>
                      <span className="muted crm-ws-meta" title={ev.kind === 'click' ? ev.url : undefined}>
                        {ev.kind === 'click' ? t('feed.clickedDetail', { subject, host: clickedHost(ev.url) }) : subject}
                        {ev.company_name ? ` · ${ev.company_name}` : ''}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="panel crm-ws-panel" aria-labelledby="crm-ws-leads" data-testid="crm-ws-leads">
          <div className="panel-head">
            <h2 className="section-label" id="crm-ws-leads">
              {t('leads.title')}
            </h2>
            <Link href={{ pathname: '/app/crm/leads', query: { owner, status: 'open' } }} className="mono panel-more">
              {t('leads.all')} →
            </Link>
          </div>
          {leads.rows.length === 0 ? (
            <p className="muted crm-ws-empty" data-testid="crm-ws-leads-empty">
              {t('leads.empty')}
            </p>
          ) : (
            <ul className="recent-list">
              {leads.rows.map((l) => (
                <li key={l.id} className="crm-ws-row" data-testid="crm-ws-lead">
                  <span className="mono crm-ws-time" title={l.last_activity_at ? when(l.last_activity_at).full : undefined}>
                    {l.last_activity_at ? when(l.last_activity_at).text : '—'}
                  </span>
                  <span className="crm-ws-main">
                    <Link href={`/app/crm/leads/${l.id}`} className="crm-ws-name">
                      {l.name}
                    </Link>
                    <span className="muted crm-ws-meta">{[l.stage_name, l.company_name].filter(Boolean).join(' · ')}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
