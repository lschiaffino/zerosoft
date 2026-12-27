import { getTranslations } from 'next-intl/server';
import { isWorkspaceAdmin, realUserId, requireUser } from '@/lib/session';
import PageHeader from '@/components/ui/PageHeader';
import PlatformSettingsLink from '@/components/app/PlatformSettingsLink';
import SettingsTabs from '@/components/ui/SettingsTabs';
import { GithubSettings, LabelsSettings } from '@/components/track/TrackSettingsClient';
import NotifySettings from '@/components/track/NotifySettings';
import PreferencesSettings from '@/components/track/PreferencesSettings';
import PulseDefaultSettings from '@/components/track/PulseDefaultSettings';
import TrackImportPanel from '@/components/track/TrackImportPanel';
import AutomationSettings from '@/components/track/planning/AutomationSettings';
import { PlanTemplatesSettings } from '@/components/track/planning/PlanTemplates';
import PlanStatusesSettings from '@/components/track/planning/PlanStatusesSettings';
import AgentAppsSettings from '@/components/track/triage/AgentAppsSettings';
import { AccessSettings, ApiSettings, AuditLogSettings, GithubExtras, IntegrationsSettings } from '@/components/track/TrackIntegrationsSettings';
import { listProjects } from '@/lib/track-data';
import { trackWorkspaceId } from '@/lib/track-labels';
import { slackNoticeWorkspace } from '@/lib/track-slack-dm';
import SlackOtherWorkspaceNotice from '@/components/track/SlackOtherWorkspaceNotice';

export const dynamic = 'force-dynamic';

export default async function TrackSettingsPage(props: {
  params: Promise<{ locale: string }>;
  searchParams?: Promise<{ tab?: string; ws?: string }>;
}) {
  const { locale } = await props.params;
  const sp = await props.searchParams;
  const rawTab = sp?.tab;
  const TABS = ['templates', 'project-statuses', 'github', 'integrations', 'api', 'access', 'audit', 'notifications', 'preferences', 'import', 'automations', 'agents'] as const;
  const tab = (TABS as readonly string[]).includes(rawTab ?? '') ? (rawTab as (typeof TABS)[number]) : 'labels';
  const user = await requireUser(locale);
  const t = await getTranslations({ locale, namespace: 'track' });
  const tp = await getTranslations({ locale, namespace: 'trackPlanning' });
  const tTriage = await getTranslations({ locale, namespace: 'trackTriage' });
  const admin = isWorkspaceAdmin(user);
  // El aviso de Slack de otro workspace (?ws=): se ofrece cambiar a ese, si la persona es parte (nunca dice más).
  const otherWorkspace =
    tab === 'notifications' && sp?.ws
      ? await slackNoticeWorkspace({
          realId: (user.actingUser ?? user).id,
          current: trackWorkspaceId(user.team?.id ?? null, user.id),
          ws: sp.ws,
          personalLabel: (await getTranslations({ locale, namespace: 'settings' }))('switcher.personal'),
        })
      : null;
  // Ejemplo de identificador con el prefijo de un proyecto real (WEB-123).
  const example =
    tab === 'github'
      ? `${((await listProjects(user.team?.id ?? null, user.id, { pageSize: 1 })).rows[0]?.slug ?? 'web').toUpperCase()}-123`
      : '';

  return (
    <div className="app-page track-page ui-page ui-page-narrow">
      <PageHeader title={t('settingsPage.title')} description={t('settingsPage.subtitle')} actions={<PlatformSettingsLink locale={locale} />} />
      <SettingsTabs
        mode="query"
        layout="top"
        label={t('settingsPage.title')}
        items={[
          { key: 'labels', label: t('labelsSettings.title') },
          { key: 'templates', label: tp('templates.tab') },
          { key: 'project-statuses', label: tp('statusSettings.tab') },
          { key: 'github', label: t('github.title') },
          { key: 'integrations', label: t('integrations.tab') },
          { key: 'api', label: t('apiSettings.tab') },
          { key: 'access', label: t('access.tab') },
          { key: 'audit', label: t('audit.tab') },
          { key: 'notifications', label: t('notifySettings.tab') },
          { key: 'preferences', label: t('prefs.tab') },
          { key: 'import', label: t('importer.tab') },
          { key: 'automations', label: tp('automation.tab') },
          { key: 'agents', label: tTriage('agents.tab') },
        ]}
      >
        {tab === 'labels' ? (
          <LabelsSettings isAdmin={admin} />
        ) : tab === 'templates' ? (
          <PlanTemplatesSettings isAdmin={admin} me={realUserId(user)} />
        ) : tab === 'project-statuses' ? (
          <PlanStatusesSettings isAdmin={admin} />
        ) : tab === 'notifications' ? (
          <>
            {otherWorkspace && <SlackOtherWorkspaceNotice teamId={otherWorkspace.teamId} workspace={otherWorkspace.name} />}
            <NotifySettings locale={locale} />
            {/* La frecuencia por defecto del resumen de updates (Pulse) del workspace: la cambia un admin. */}
            <PulseDefaultSettings />
          </>
        ) : tab === 'preferences' ? (
          <PreferencesSettings />
        ) : tab === 'import' ? (
          <TrackImportPanel isAdmin={admin} />
        ) : tab === 'automations' ? (
          <AutomationSettings isAdmin={admin} />
        ) : tab === 'agents' ? (
          <AgentAppsSettings isAdmin={admin} />
        ) : tab === 'integrations' ? (
          <IntegrationsSettings locale={locale} />
        ) : tab === 'api' ? (
          <ApiSettings />
        ) : tab === 'access' ? (
          <AccessSettings isAdmin={admin} />
        ) : tab === 'audit' ? (
          <AuditLogSettings isAdmin={admin} locale={locale} />
        ) : (
          <>
            <GithubSettings isAdmin={admin} locale={locale} example={example} />
            <GithubExtras isAdmin={admin} />
          </>
        )}
      </SettingsTabs>
    </div>
  );
}
