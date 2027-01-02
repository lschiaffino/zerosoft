import { redirect } from 'next/navigation';
import { personalSpaceEnabled } from '@/lib/personal-space';
import { strandedPersonalLines } from '@/lib/personal-space-data';
import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { requireUser } from '@/lib/session';
import { isWorkspaceAdmin } from '@/lib/session';
import { can } from '@/lib/permissions';
import { inviteAppsOf } from '@/lib/capabilities';
import LinesInvite from '@/components/groups/LinesInvite';
import { availableProviders, getSettings, groupsBaseUrl, listLabels, listNumbers, listPeople, listPropertyDefs, listQuickReplies } from '@/lib/groups';
import { pageViewer } from '@/lib/groups-page';
import { numberManager, withManage } from '@/lib/groups-number-perms';
import { withNumberStats } from '@/lib/groups-number-stats';
import { listLineGroups } from '@/lib/groups-line-groups';
import { getPresence, listRules, listTeams, workspacePeople } from '@/lib/groups-inbox';
import AssignmentSettings from '@/components/groups/AssignmentSettings';
import { aiEnabled } from '@/lib/ai';
import { groupsAiFakeActive } from '@/lib/groups-flag';
import { getPlatformSettings, listLabelAccess } from '@/lib/groups-access';
import { listIntegrations } from '@/lib/groups-integrations';
import { HUBSPOT_SCOPES, getHubspot, getHubspotSyncStatus } from '@/lib/groups-hubspot';
import { WEBHOOK_EVENTS } from '@/lib/webhooks-events';
import PageHeader from '@/components/ui/PageHeader';
import PlatformSettingsLink from '@/components/app/PlatformSettingsLink';
import SettingsTabs from '@/components/ui/SettingsTabs';
import ChatStyleSection from '@/components/chat-style/ChatStyleSection';
import DisplaySection from '@/components/chat-style/DisplaySection';
import ScreenLockSection from '@/components/chat-lock/ScreenLockSection';
import NumbersSettings, { type LinesScope } from '@/components/groups/NumbersSettings';
import { getWorkspaceMode } from '@/lib/home';
import InternalContactsPanel from '@/components/groups/InternalContacts';
import ScheduledExportsPanel from '@/components/groups/ScheduledExportsPanel';
import PeriskopeImport from '@/components/groups/PeriskopeImport';
import { LabelsPanel, PropertiesPanel, QuickRepliesPanel, TicketRulesPanel } from '@/components/groups/SettingsPanels';
import CatalogPanel from '@/components/groups/wa/CatalogPanel';
import { AccessPanel, AppsPanel, AuditLog, IntegrationsPanel } from '@/components/groups/PlatformPanels';

export const dynamic = 'force-dynamic';

const API_ROUTES = [
  'GET /api/v1/groups/chats',
  'GET, PATCH /api/v1/groups/chats/:id',
  'GET, POST /api/v1/groups/chats/:id/messages',
  'GET, POST /api/v1/groups/chats/:id/members',
  'POST /api/v1/groups/groups',
  'GET /api/v1/groups/numbers',
  'GET, POST /api/v1/groups/labels',
  'GET, POST /api/v1/groups/tickets',
  'GET, PATCH /api/v1/groups/tickets/:id',
  'GET, POST /api/v1/groups/broadcasts',
  'GET, POST /api/v1/groups/recurring',
  'POST /api/v1/groups/mcp',
  'POST /api/v1/groups/hubspot/send',
];

const TABS = ['numbers', 'invite', 'labels', 'quick', 'catalog', 'properties', 'ticketFields', 'assignment', 'tickets', 'access', 'internal', 'audit', 'exports', 'integrations', 'migrate', 'api', 'apps', 'appearance'] as const;
/** Nombres viejos o cercanos de pestañas que llevan a la que corresponde. */
const TAB_ALIASES: Record<string, (typeof TABS)[number]> = {
  rules: 'tickets',
  sla: 'tickets',
  webhooks: 'integrations',
  replies: 'quick',
  products: 'catalog',
  fields: 'ticketFields',
  teams: 'assignment',
  'round-robin': 'assignment',
  permissions: 'access',
  privacy: 'access',
  mcp: 'integrations',
  slack: 'integrations',
  hubspot: 'integrations',
  log: 'audit',
  export: 'exports',
  csv: 'exports',
  mobile: 'apps',
  notifications: 'apps',
  periskope: 'migrate',
  import: 'migrate',
};

/** La conexión con HubSpot y, si está conectado, cómo viene el sync (solo lo ve un admin). */
async function hubspotWithStatus(ws: string) {
  const dto = await getHubspot(ws);
  return { ...dto, sync: dto.connected ? await getHubspotSyncStatus(ws) : null };
}

export default async function GroupsSettingsPage(props: { params: Promise<{ locale: string }>; searchParams: Promise<{ tab?: string; new?: string; reconnect?: string; relink?: string; profile?: string }> }) {
  const { locale } = await props.params;
  const sp = await props.searchParams;
  const user = await requireUser(locale);
  const t = await getTranslations({ locale, namespace: 'groups' });
  const tw = await getTranslations({ locale, namespace: 'inboxWa' });
  const alias = sp.tab ? TAB_ALIASES[sp.tab] : undefined;
  if (alias) redirect(`/${locale}/app/lines/settings?tab=${alias}`);
  const tab = (TABS as readonly string[]).includes(sp.tab ?? '') ? (sp.tab as (typeof TABS)[number]) : 'numbers';
  const admin = isWorkspaceAdmin(user);
  // Admin de Lines (`lines.admin`, lib/capabilities.ts): ajustes de Lines que no salen de Lines. Accesos, equipos,
  // contactos internos, registro, integraciones (mandan chats afuera), webhooks e importar siguen siendo de admins.
  const linesAdmin = admin || can(user, 'lines.admin');

  let body;
  if (tab === 'numbers') {
    // Admins administran todas las líneas; un member con permiso para conectar números, las suyas.
    const manager = numberManager(user);
    const viewer = await pageViewer(user);
    const people = await listPeople(user.id);
    // Qué líneas ve, para decirlo arriba de la tabla. Solo explica: la lista sale igual de listNumbers.
    const workspaceName = user.workspace?.name || t('lines.scopeThisWorkspace');
    const scope: LinesScope =
      (await getWorkspaceMode(user)) === 'personal' || people.length <= 1
        ? (await personalSpaceEnabled())
          ? { kind: 'personal' }
          : { kind: 'solo' }
        : viewer.linesScoped
          ? { kind: 'member', workspace: workspaceName }
          : { kind: 'admin', workspace: workspaceName };
    // Líneas que la persona dejó en su espacio personal, ahora oculto: solo se lo avisa a ella.
    const strandedLines = user.actingUser ? await strandedPersonalLines(user.actingUser.id).catch(() => 0) : 0;
    body = (
      <NumbersSettings
        strandedLines={strandedLines}
        initial={await withNumberStats(user.id, viewer, withManage(manager, await listNumbers(user.id, viewer)))}
        people={people}
        scope={scope}
        teams={(await listTeams(user.id)).map((tm) => ({ id: tm.id, name: tm.name }))}
        providers={availableProviders()}
        canEdit={manager.canAdd}
        isAdmin={admin}
        me={manager.me}
        initialGroups={await listLineGroups(user.id, await pageViewer(user))}
        openNew={sp.new === '1'}
        reconnect={sp.reconnect ?? null}
        focus={sp.relink ?? null}
        openProfile={sp.profile ?? null}
      />
    );
  }
  else if (tab === 'invite') body = <LinesInvite allowed={admin || inviteAppsOf(user).includes('groups')} locale={locale} />;
  else if (tab === 'labels') body = <LabelsPanel initial={await listLabels(user.id, await pageViewer(user))} />;
  else if (tab === 'quick') body = <QuickRepliesPanel initial={await listQuickReplies(user.id)} />;
  // Catálogo de productos del workspace, como el de WhatsApp Business (se manda desde Adjuntar › Catálogo).
  else if (tab === 'catalog') body = <CatalogPanel api="/api/groups/catalog" />;
  else if (tab === 'properties') body = <PropertiesPanel initial={await listPropertyDefs(user.id)} canEdit={linesAdmin} />;
  else if (tab === 'ticketFields') body = <PropertiesPanel initial={await listPropertyDefs(user.id, 'ticket')} canEdit={linesAdmin} scope="ticket" />;
  else if (tab === 'tickets')
    body = <TicketRulesPanel initial={await getSettings(user.id)} canEdit={linesAdmin} workspaceAdmin={admin} aiAvailable={aiEnabled() || groupsAiFakeActive()} />;
  else if (tab === 'assignment') {
    const [teams, rules, people, numbers, labels, presence] = await Promise.all([
      listTeams(user.id),
      listRules(user.id),
      workspacePeople(user.id),
      listNumbers(user.id, await pageViewer(user)),
      listLabels(user.id),
      getPresence(user.id),
    ]);
    body = (
      <AssignmentSettings
        teams={teams}
        rules={rules}
        people={people}
        numbers={numbers.map((n) => ({ id: n.id, name: n.name, phone: n.phone }))}
        labels={labels.map((l) => ({ id: l.id, name: l.name, color: l.color }))}
        presence={presence}
        canEdit={admin}
      />
    );
  } else if (tab === 'access')
    body = admin ? (
      <AccessPanel
        initial={await getPlatformSettings(user.id)}
        access={await listLabelAccess(user.id)}
        labels={(await listLabels(user.id)).map((l) => ({ id: l.id, name: l.name, color: l.color }))}
        people={await listPeople(user.id)}
        canEdit={admin}
      />
    ) : (
      <p className="ui-help">{t('access.adminsOnly')}</p>
    );
  // Contactos internos (lib/internal-contacts.ts): los cambian los admins; el resto ve qué quiere decir.
  else if (tab === 'internal') body = admin ? <InternalContactsPanel apiBase="/api/groups/internal" /> : <p className="ui-help">{t('wa.internal.adminsOnly')}</p>;
  else if (tab === 'audit')
    body = admin ? (
      <div className="ui-fields">
        <p className="ui-help">{t('audit.intro')}</p>
        <AuditLog people={await listPeople(user.id)} />
      </div>
    ) : (
      <p className="ui-help">{t('access.adminsOnly')}</p>
    );
  // Exportaciones programadas (lib/chat-exports.ts): como la descarga, de admins.
  else if (tab === 'exports') body = admin ? <ScheduledExportsPanel app="lines" /> : <p className="ui-help">{t('access.adminsOnly')}</p>;
  else if (tab === 'integrations')
    body = admin ? (
      <IntegrationsPanel
        integrations={await listIntegrations(user.id)}
        hubspot={await hubspotWithStatus(user.id)}
        hubspotScopes={HUBSPOT_SCOPES}
        events={WEBHOOK_EVENTS.filter((e) => e.startsWith('groups.'))}
        canEdit={admin}
        mcpUrl={`${groupsBaseUrl()}/api/v1/groups/mcp`}
      />
    ) : (
      <p className="ui-help">{t('access.adminsOnly')}</p>
    );
  else if (tab === 'migrate') body = admin ? <PeriskopeImport /> : <p className="ui-help">{t('access.adminsOnly')}</p>;
  else if (tab === 'apps') body = <AppsPanel />;
  else if (tab === 'appearance')
    body = (
      <div className="ui-fields">
        <ChatStyleSection />
        <DisplaySection />
        <ScreenLockSection app="lines" />
      </div>
    );
  else
    body = (
      <div className="ui-fields gr-api">
        <p>{t('api.intro')}</p>
        <ul className="gr-mini-list gr-mono">
          {API_ROUTES.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
        <p className="ui-help">
          {t('api.docs')} <Link href="/docs#groups">{t('api.docsLink')}</Link>
        </p>
        <p className="ui-help">
          {t('api.scopes')} <Link href="/app/settings/api">{t('api.keys')}</Link>
        </p>
        <p>{t('api.webhooks')}</p>
        <ul className="gr-mini-list gr-mono">
          {WEBHOOK_EVENTS.filter((e) => e.startsWith('groups.')).map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
        <p className="ui-help">
          {t('api.webhooksManage')} <Link href="/app/lines/settings?tab=integrations">{t('settings.tabs.integrations')}</Link>
        </p>
        <p className="ui-help">
          {t('api.flow')} <Link href="/app/flow">Flow</Link>
        </p>
        <p className="ui-help">{t('api.hubspotWorkflow')}</p>
      </div>
    );

  return (
    <div className="ui-page">
      <PageHeader title={t('settings.title')} description={t('settings.desc')} actions={<PlatformSettingsLink locale={locale} />} />
      <SettingsTabs mode="query" param="tab" items={TABS.map((k) => ({ key: k, label: k === 'appearance' ? tw('display.tab') : t(`settings.tabs.${k}`) }))}>
        {body}
      </SettingsTabs>
    </div>
  );
}
