import type { ReactNode } from 'react';
import { canCreateDocPage } from '@/lib/docs-guard';
import { getTranslations } from 'next-intl/server';
import { cookies, headers } from 'next/headers';
import { sessionGuardScript, WHO_COOKIE_NAME } from '@/lib/session-guard';
import { redirect } from 'next/navigation';
import { DEMO_EMAIL, DEMO_MODE, requireUser } from '@/lib/session';
import { RETURN_PATH_HEADER } from '@/lib/return-path';
import { CSP_NONCE_HEADER } from '@/lib/csp';
import RootClass from '@/components/ui/RootClass';
import { appFromPath, isComingSoon, PRODUCT_KEYS } from '@/lib/products';
import { isStaff, loadWorkspaceFeaturedApps } from '@/lib/workspace-apps';
import PreviewBanner from '@/components/app/PreviewBanner';
import { listMyWorkspaces, userCanUseApp } from '@/lib/workspace';
import type { SwitcherEntry } from '@/components/app/WorkspaceSwitcher';
import OfflineIdentity from '@/components/app/OfflineIdentity';
import { countDueTasks } from '@/lib/crm';
import { sessionScope } from '@/lib/crm-visibility';
import { getWorkspaceMode } from '@/lib/home';
import { chosenApps, parseProfile } from '@/lib/onboarding';
import DesktopSeen from '@/components/desktop/DesktopSeen';
import AppSidebar from '@/components/app/AppSidebar';
import AppTopbar from '@/components/app/AppTopbar';
import AppAccent from '@/components/app/AppAccent';
import CommandSearch from '@/components/app/CommandSearch';
import SettingHighlighter from '@/components/app/SettingHighlighter';
import AssistantPanel from '@/components/assistant/AssistantPanel';
import MenuLayerGuard from '@/components/app/MenuLayerGuard';
import KeyboardViewport from '@/components/app/KeyboardViewport';
import DictationHost from '@/components/voice/DictationHost';
import MeetingReminders from '@/components/voice/MeetingReminders';
import RecorderProvider from '@/components/voice/RecorderProvider';
import TimezoneCookie from '@/components/app/TimezoneCookie';
import SpeedBeacon from '@/components/app/SpeedBeacon';
import ActiveTabIntoView from '@/components/app/ActiveTabIntoView';
import { SupportIdentify } from '@/components/SupportWidget';
import WorkspaceGuard from '@/components/app/WorkspaceGuard';
import { supportWidgetId } from '@/lib/support';
import { signVisitorIdentity } from '@/lib/chat-identity';
import { getUserTimeZone } from '@/lib/user-tz';
import { SIDEBAR_COLLAPSED_SCRIPT } from '@/lib/sidebar-collapsed';
import ClientMessages from '@/components/i18n/ClientMessages';
import { settingsSectionHref, settingsSectionKeys } from '@/lib/settings-nav';
import AppPwa from '@/components/app/AppPwa';
import ThemeProvider from '@/components/theme/ThemeProvider';
import { getThemePref } from '@/lib/color-theme-server';
import LookProvider from '@/components/theme/LookProvider';
import { lookSyncScript } from '@/lib/look';
import { lookOf } from '@/lib/look-server';
// CSS común a toda la app: link.css trae la base de páginas, tablas y filtros
// que usan todas las apps, app-shared.css las reglas de otras hojas que se usan
// fuera de su app (ver su encabezado). Cada app importa su hoja en su layout.
import '@/styles/link.css';
import '@/styles/app-shared.css';
import '@/styles/app.css';
import '@/styles/color.css';
import '@/styles/voice-host.css';
import '@/styles/workspace.css';
import '@/styles/assistant.css';
import '@/styles/settings-nav.css';
import { isSettingsEmbed } from '@/lib/settings-embed';
import { settingsNavGroups } from '@/lib/settings-nav-server';
import PlatformSettingsNav from '@/components/app/PlatformSettingsNav';
import SettingsEmbedGuard from '@/components/app/SettingsEmbedGuard';
import DesktopUpdateBanner from '@/components/app/DesktopUpdateBanner';
import NavProgress from '@/components/app/NavProgress';
import RouterNudge from '@/components/app/RouterNudge';
import IntentPrefetch from '@/components/app/IntentPrefetch';
import { Suspense } from 'react';
import { after } from 'next/server';
import { touchLifecycleActivity } from '@/lib/lifecycle/scheduler';

export const dynamic = 'force-dynamic';

export default async function AppLayout(
  props: {
    children: ReactNode;
    params: Promise<{ locale: string }>;
  }
) {
  const params = await props.params;

  const {
    locale
  } = params;

  const {
    children
  } = props;

  const user = await requireUser(locale);
  // La cookie de sesión con la que se arma esta página (la revisa sessionGuardScript al abrirla).
  const whoCookie = (await cookies()).get(WHO_COOKIE_NAME)?.value ?? '';
  // Nonce de la CSP de la app (middleware, lib/csp.ts) para los scripts en línea de este layout.
  const nonce = (await headers()).get(CSP_NONCE_HEADER) ?? undefined;
  const real = user.actingUser ?? user;
  // Última actividad para los emails de ciclo de vida (después de responder; nunca frena la página).
  try {
    after(() => touchLifecycleActivity(real));
  } catch {
    /* fuera de una request */
  }
  const path = (await headers()).get(RETURN_PATH_HEADER) ?? '';
  const welcome = /^\/(?:en|es|pt)\/app\/welcome(?:[/?]|$)/.test(path);
  // Primer ingreso: el onboarding (salvo el usuario demo compartido).
  const skipOnboarding = DEMO_MODE && real.email === DEMO_EMAIL;
  if (!real.onboarded_at && !skipOnboarding && !welcome) {
    redirect(`/${locale}/app/welcome${user.actingUser ? '?invited=1' : ''}`);
  }
  if (welcome) {
    // El onboarding va sin el chrome de la app.
    return (
      <ClientMessages locale={locale} namespaces={['settings.welcome', 'settings.switcher', 'link.common']}>
        <main className="wl-page">
          {/* Sin el botón de feedback ni el widget de soporte (styles/workspace.css). */}
          <RootClass name="has-wl-page" nonce={nonce} />
          {children}
        </main>
      </ClientMessages>
    );
  }
  // Acceso por app (team_members.apps): una página de una app que la persona no
  // tiene en el workspace activo ya se armó con su workspace propio (lib/session):
  // se la manda al inicio con el aviso.
  // Una app "Próximamente" cortada por la plataforma va a su página de lista de espera; si el staff la abre pero
  // no la tiene (apps de la persona), es el aviso de acceso de siempre.
  if (user.blockedApp) redirect(isComingSoon(user.blockedApp) && user.blockedApps?.includes(user.blockedApp) ? `/${locale}/app/soon/${user.blockedApp}` : `/${locale}/app?blocked=${user.blockedApp}`);
  // El workspace exige dos pasos y la persona no los tiene: primero los activa.
  if (user.mfaRequiredBy && !/^\/(?:en|es|pt)\/app\/settings\/security(?:[/?]|$)/.test(path)) {
    redirect(`/${locale}/app/settings/security?required=1`);
  }
  // El workspace exige entrar por SSO: al IdP (o elegir otro workspace) desde /auth/sso.
  if (user.ssoRequiredBy) redirect(`/${locale}/auth/sso?team=${encodeURIComponent(user.ssoRequiredBy.id)}&error=sso_required`);
  // Ventana de Ajustes del escritorio (user agent zerosoft-settings/): solo la nav de Ajustes
  // (con las secciones nativas de la app) y la sección, sin el chrome de la app.
  if (isSettingsEmbed((await headers()).get('user-agent'))) {
    const [tNav, navGroups, embedTheme] = await Promise.all([
      getTranslations({ locale, namespace: 'settings.nav' }),
      settingsNavGroups(user, locale, { desktop: true }),
      getThemePref(),
    ]);
    // assistant.access: Ajustes › Cuenta muestra el acceso del asistente a los chats (ChatAccessSettings); sin el
    // chrome de la app no llega el namespace assistant de abajo (MISSING_MESSAGE en la ventana del escritorio).
    return (
      <ClientMessages locale={locale} namespaces={['settings.switcher', 'settings.sections', 'settings.search', 'link.common', 'common.theme', 'assistant.access']}>
        <ThemeProvider initial={embedTheme}>
          <LookProvider initial={lookOf(real)}>
          <div className="st-embed">
            <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: lookSyncScript(lookOf(real)) + sessionGuardScript(whoCookie, `/${locale}/auth/signin`) }} />
            <OfflineIdentity id={`${user.actingUser?.id ?? user.id}:${user.id}`} />
            <SettingsEmbedGuard />
            <PlatformSettingsNav
              embed
              groups={navGroups}
              label={tNav('label')}
              selectLabel={tNav('select')}
            />
            <main className="st-embed-main app-content">{children}</main>
            <Suspense fallback={null}>
              <SettingHighlighter />
            </Suspense>
          </div>
          </LookProvider>
        </ThemeProvider>
      </ClientMessages>
    );
  }
  // Apps que abre (las tres capas de lib/app-access.ts): sidebar, switcher y Cmd+K salen de acá.
  const openable = PRODUCT_KEYS.filter((key) => userCanUseApp(user, key));
  const allowedApps = openable.length === PRODUCT_KEYS.length ? ('*' as const) : openable;
  const staff = isStaff(real.email);
  // Staff dentro de una app "Próximamente": vista previa interna, con aviso.
  const pathApp = appFromPath(path);
  const previewApp = pathApp && isComingSoon(pathApp) && userCanUseApp(user, pathApp) ? pathApp : null;
  // Entrada activa del switcher: el workspace ajeno, un equipo propio de antes de 128, o el propio (null).
  const effective = user.actingUser ? (user.workspace?.id ?? null) : user.team ? (real.active_team_id ?? null) : null;
  // Las lecturas de la base arrancan juntas (en Turso cada query es un RTT): el switcher, el permiso
  // de crear en Docs y la firma del widget de soporte no esperan a las traducciones ni entre sí.
  // El espacio personal oculto no se lista, salvo que la sesión esté en él (lib/personal-space.ts).
  const workspacesP = listMyWorkspaces(real, undefined, { current: effective }).catch(() => []);
  const docsCanCreateP = canCreateDocPage(user, {}).catch(() => true);
  // Widget de soporte: el email de la persona logueada va firmado (HMAC con el
  // secreto del widget, calculado acá) para que el inbox lo marque verificado.
  const supportId = DEMO_MODE ? null : supportWidgetId();
  const supportEmail = user.actingUser?.email ?? user.email;
  const supportUserHashP = supportId ? signVisitorIdentity(supportId, supportEmail) : Promise.resolve(null);
  supportUserHashP.catch(() => {}); // se espera abajo; esto solo evita un rechazo sin manejar mientras tanto
  const tGuard = await getTranslations({ locale, namespace: 'settings.access' });
  const tTriage = await getTranslations({ locale, namespace: 'trackTriage' });
  const tAnalyticsReplay = await getTranslations({ locale, namespace: 'analyticsReplay' });
  const tAnalyticsMore = await getTranslations({ locale, namespace: 'analyticsMore' });
  const tBi = await getTranslations({ locale, namespace: 'bi' });
  // Lecturas independientes en paralelo (en Turso cada query es un RTT).
  const [tSettings, tSide, tLink, tCrm, tDocs, tCalendar, tTrack, tChat, tFlow, tNotes, tBoard, tAgents, tRobots, tGroups, tVoice, tRec, tTalk, tDesign, tShop, tAnalytics, tSocial, tHiring, tPeople, tBooks, tSign, tForms, tSend, tInbox, tCalls, tFleet, tTime, tCrew, tRelay, tasksDue, serverTz, tPlanning, mode, tCat, featuredApps] =
    await Promise.all([
      getTranslations({ locale, namespace: 'settings' }),
      getTranslations({ locale, namespace: 'common.sidebar' }),
      getTranslations({ locale, namespace: 'link' }),
      getTranslations({ locale, namespace: 'crm' }),
      getTranslations({ locale, namespace: 'docs' }),
      getTranslations({ locale, namespace: 'calendar' }),
      getTranslations({ locale, namespace: 'track' }),
      getTranslations({ locale, namespace: 'chat' }),
      getTranslations({ locale, namespace: 'flow' }),
      getTranslations({ locale, namespace: 'notes' }),
      getTranslations({ locale, namespace: 'board' }),
      getTranslations({ locale, namespace: 'agents' }),
      getTranslations({ locale, namespace: 'robots' }),
      getTranslations({ locale, namespace: 'groups' }),
      getTranslations({ locale, namespace: 'voice' }),
      getTranslations({ locale, namespace: 'rec' }),
      getTranslations({ locale, namespace: 'talk' }),
      getTranslations({ locale, namespace: 'design' }),
      getTranslations({ locale, namespace: 'shop' }),
      getTranslations({ locale, namespace: 'analytics' }),
      getTranslations({ locale, namespace: 'social' }),
      getTranslations({ locale, namespace: 'hiring' }),
      getTranslations({ locale, namespace: 'people' }),
      getTranslations({ locale, namespace: 'books' }),
      getTranslations({ locale, namespace: 'sign' }),
      getTranslations({ locale, namespace: 'forms' }),
      getTranslations({ locale, namespace: 'send' }),
      getTranslations({ locale, namespace: 'inbox' }),
      getTranslations({ locale, namespace: 'calls' }),
      getTranslations({ locale, namespace: 'fleet' }),
      getTranslations({ locale, namespace: 'time' }),
      getTranslations({ locale, namespace: 'crew' }),
      getTranslations({ locale, namespace: 'relay' }),
      // El badge no puede tirar todas las páginas de la app: sin la tabla o con un error, 0.
      sessionScope(user).then((scope) => countDueTasks(user.id, scope)).catch((err) => {
        console.error('[app layout] countDueTasks', err);
        return 0;
      }),
      getUserTimeZone(),
      getTranslations({ locale, namespace: 'trackPlanning' }),
      getWorkspaceMode(user),
      getTranslations({ locale, namespace: 'common.categories' }),
      // Apps destacadas del workspace (Ajustes › Apps del workspace); el menú no puede tirar la app: con un error, ninguna.
      loadWorkspaceFeaturedApps(user.id).catch((err) => {
        console.error('[app layout] loadWorkspaceFeaturedApps', err);
        return [];
      }),
    ]);
  const [workspaceRows, docsCanCreate, supportUserHash] = await Promise.all([workspacesP, docsCanCreateP, supportUserHashP]);
  const workspaces: SwitcherEntry[] = workspaceRows.map((w) => ({ ...w, current: w.teamId === effective }));
  if (workspaces.length && !workspaces.some((w) => w.current)) workspaces[0].current = true;
  // El layout raíz es estático y no conoce la cookie del modo de color: la app, que ya es
  // dinámica, la pasa desde el servidor (el selector y Excalidraw arrancan con el modo correcto).
  const themePref = await getThemePref();

  return (
    // Cliente: lo que usan el sidebar y Cmd+K de otras apps; cada app suma su
    // namespace en su layout.
    <ClientMessages locale={locale} namespaces={['settings.switcher', 'board.list', 'notes.actions', 'notes.nav', 'track.cmdk', 'trackPlanning.cmdk', 'settings.sections', 'settings.cmdk', 'settings.keywords', 'settings.search', 'settings.desktopUpdate', 'voice.host', 'voice.errors', 'voice.cmdk', 'crmStage.cmdk', 'voice.recorder', 'voice.reminders', 'voice.prompts', 'rec.signout', 'notes.signOut', 'assistant']}>
      <ThemeProvider initial={themePref}>
      <LookProvider initial={lookOf(real)}>
      {/* El aspecto de la cuenta (users.ui_look) antes del primer paint de la app, aunque este navegador no tenga la cookie. */}
      <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: lookSyncScript(lookOf(real)) }} />
      <RecorderProvider owner={`${user.actingUser?.id ?? user.id}:${user.id}`}>
      {/* El script pone sidebar-collapsed antes del primer paint; React no toca la clase al hidratar. */}
      <div className="app-frame" suppressHydrationWarning>
        <AppAccent />
        {/* Una copia guardada para usar sin conexión no se muestra si la sesión del navegador ya no es la misma (lib/session-guard.ts). */}
        <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: sessionGuardScript(whoCookie, `/${locale}/auth/signin`) }} />
        <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: SIDEBAR_COLLAPSED_SCRIPT }} />
        {/* La banda es sticky: <html> deja su alto libre al hacer scroll a un ancla (styles/app.css). */}
        <RootClass name="has-app-frame" nonce={nonce} />
        <OfflineIdentity id={`${user.actingUser?.id ?? user.id}:${user.id}`} />
        <AppPwa />
        {/* La app de escritorio avisa una vez que se abrió con esta cuenta ("Primeros pasos"). */}
        {!parseProfile(real.profile).desktopSeenAt && <DesktopSeen />}
        <AppSidebar
          docsCanCreate={docsCanCreate}
          demo={DEMO_MODE}
          mode={mode}
          chosenApps={chosenApps(real.profile)}
          featuredApps={featuredApps}
          tasksDue={tasksDue}
          user={{
            name: user.actingUser?.name ?? user.name,
            email: user.actingUser?.email ?? user.email,
            image: user.actingUser?.image ?? user.image,
            id: user.actingUser?.id ?? user.id,
            ws: user.id,
          }}
          teamName={user.actingUser ? (user.workspace?.name ?? user.team?.name ?? null) : null}
          workspaces={workspaces}
          allowedApps={allowedApps}
          staff={staff}
          crumb={
            <AppTopbar
              sections={[
                { href: '/app/links', label: tLink('tabs.links') },
                { href: '/app/links/overview', label: tLink('tabs.overview') },
                { href: '/app/links/new', label: tLink('tabs.new') },
                { href: '/app/links/bulk', label: tLink('new.title') },
                { href: '/app/links/import', label: tLink('new.title') },
                { href: '/app/links/domains', label: tLink('domains.title') },
                { href: '/app/links/bio', label: tLink('tabs.bio') },
                { href: '/app/links/analytics', label: tLink('tabs.analytics') },
                { href: '/app/links/folders', label: tLink('folders.title') },
                { href: '/app/settings', label: tSide('settings') },
                ...settingsSectionKeys(true).map((key) => ({ href: settingsSectionHref(key), label: tSettings(`sections.${key}`) })),
                // Ajustes de las apps que no los tenían (los demás están en su bloque).
                { href: '/app/links/settings', label: tSide('appSettings') },
                { href: '/app/docs/settings', label: tSide('appSettings') },
                { href: '/app/notes/settings', label: tSide('appSettings') },
                { href: '/app/board/settings', label: tSide('appSettings') },
                { href: '/app/flow/settings', label: tSide('appSettings') },
                { href: '/app/agents/settings', label: tSide('appSettings') },
                { href: '/app/robots/settings', label: tSide('appSettings') },
                { href: '/app/voice/settings', label: tSide('appSettings') },
                { href: '/app/rec/settings', label: tSide('appSettings') },
                { href: '/app/talk/settings', label: tSide('appSettings') },
                { href: '/app/design/settings', label: tSide('appSettings') },
                { href: '/app/shop/settings', label: tSide('appSettings') },
                { href: '/app/pulse/settings', label: tSide('appSettings') },
                { href: '/app/people/settings', label: tSide('appSettings') },
                { href: '/app/books/settings', label: tSide('appSettings') },
                { href: '/app/forms/settings', label: tSide('appSettings') },
                { href: '/app/send/settings', label: tSide('appSettings') },
                { href: '/app/inbox/settings', label: tSide('appSettings') },
                { href: '/app/calls/settings', label: tSide('appSettings') },
                { href: '/app/fleet/settings', label: tSide('appSettings') },
                { href: '/app/time/settings', label: tSide('appSettings') },
                { href: '/app/crew/settings', label: tSide('appSettings') },
                { href: '/app/relay/settings', label: tSide('appSettings') },
                { href: '/app/crm', label: tCrm('tabs.overview') },
                { href: '/app/crm/workspace', label: tCrm('workspace.title') },
                { href: '/app/crm/contacts', label: tCrm('tabs.contacts') },
                { href: '/app/crm/contacts/duplicates', label: tCrm('contacts.dupes.title') },
                { href: '/app/crm/companies', label: tCrm('tabs.companies') },
                { href: '/app/crm/companies/duplicates', label: tCrm('record.more.duplicates') },
                { href: '/app/crm/deals', label: tCrm('tabs.deals') },
                { href: '/app/crm/lists', label: tCrm('tabs.lists') },
                { href: '/app/crm/leads', label: tCrm('tabs.leads') },
                { href: '/app/crm/tickets', label: tCrm('tabs.tickets') },
                { href: '/app/crm/objects', label: tCrm('tabs.objects') },
                { href: '/app/crm/products', label: tCrm('tabs.products') },
                { href: '/app/crm/quotes', label: tCrm('tabs.quotes') },
                { href: '/app/crm/forms', label: tCrm('tabs.forms') },
                { href: '/app/crm/documents', label: tCrm('tabs.documents') },
                { href: '/app/crm/videos', label: tCrm('tabs.videos') },
                { href: '/app/crm/tasks', label: tCrm('tabs.tasks') },
                { href: '/app/crm/meetings', label: tCrm('tabs.meetings') },
                { href: '/app/crm/calls', label: tCrm('tabs.calls') },
                { href: '/app/crm/sequences', label: tCrm('tabs.sequences') },
                { href: '/app/crm/playbooks', label: tCrm('tabs.playbooks') },
                { href: '/app/crm/approvals', label: tCrm('approvals.title') },
                { href: '/app/crm/tasks/queue', label: tCrm('queue.title') },
                { href: '/app/crm/templates', label: tCrm('tabs.templates') },
                { href: '/app/crm/dashboards', label: tCrm('tabs.dashboards') },
                { href: '/app/crm/analytics', label: tCrm('tabs.analytics') },
                { href: '/app/crm/reports', label: tCrm('tabs.reports') },
                { href: '/app/crm/reports/custom', label: tCrm('reportBuilder.nav.custom') },
                { href: '/app/crm/forecast', label: tCrm('tabs.forecast') },
                { href: '/app/crm/workflows', label: tCrm('tabs.workflows') },
                { href: '/app/crm/agents', label: tCrm('tabs.agents') },
                { href: '/app/crm/settings', label: tCrm('tabs.crmSettings') },
                { href: '/app/crm/trash', label: tCrm('tabs.trash') },
                { href: '/app/crm/data-quality', label: tCrm('dataQuality.title') },
                { href: '/app/crm/exports', label: tCrm('exportJobs.title') },
                { href: '/app/crm/audit', label: tCrm('audit.title') },
                { href: '/app/crm/views', label: tCrm('views.all.title') },
                { href: '/app/docs', label: tDocs('sidebar.pages') },
                { href: '/app/docs/import', label: tDocs('notionImport.title') },
                { href: '/app/docs/duplicate', label: tDocs('duplicatePublic.title') },
                { href: '/app/docs/analytics', label: tDocs('report.nav') },
                { href: '/app/calendar', label: tCalendar('sidebar.overview') },
                { href: '/app/calendar/event-types', label: tCalendar('sidebar.eventTypes') },
                { href: '/app/calendar/routing', label: tCalendar('sidebar.routing') },
                { href: '/app/calendar/polls', label: tCalendar('sidebar.polls') },
                { href: '/app/calendar/bookings', label: tCalendar('sidebar.bookings') },
                { href: '/app/calendar/availability', label: tCalendar('sidebar.availability') },
                { href: '/app/calendar/settings', label: tCalendar('sidebar.settings') },
                { href: '/app/calendar/analytics', label: tCalendar('sidebar.analytics') },
                { href: '/app/track', label: tTrack('sidebar.overview') },
                { href: '/app/track/overview', label: tTrack('sidebar.overview') },
                { href: '/app/track/my-tasks', label: tTrack('sidebar.myTasks') },
                { href: '/app/track/drafts', label: tTrack('sidebar.drafts') },
                { href: '/app/track/teams', label: tTrack('sidebar.projects') },
                { href: '/app/track/team', label: tTrack('sidebar.projects') },
                { href: '/app/track/issues', label: tTrack('sidebar.issues') },
                // Sin estas la banda decía "Overview" en la página de un label y en un issue
                // (en un issue, TrackBranch la cambia por el nombre del team cuando lo conoce).
                { href: '/app/track/issue', label: tTrack('sidebar.issues') },
                { href: '/app/track/labels', label: tTrack('labelsSettings.title') },
                { href: '/app/track/customers', label: tTrack('sidebar.customers') },
                { href: '/app/track/forms', label: tTrack('sidebar.forms') },
                { href: '/app/track/inbox', label: tTrack('sidebar.inbox') },
                { href: '/app/track/search', label: tPlanning('sidebar.search') },
                { href: '/app/track/projects', label: tPlanning('sidebar.plans') },
                { href: '/app/track/plans', label: tPlanning('sidebar.plans') },
                { href: '/app/track/initiatives', label: tPlanning('sidebar.initiatives') },
                { href: '/app/track/updates', label: tPlanning('sidebar.updates') },
                { href: '/app/track/roadmap', label: tPlanning('sidebar.roadmap') },
                { href: '/app/track/cycles', label: tPlanning('sidebar.cycles') },
                { href: '/app/track/releases', label: tTrack('sidebar.releases') },
                { href: '/app/track/analytics', label: tPlanning('sidebar.analytics') },
                { href: '/app/track/insights', label: tPlanning('sidebar.insights') },
                { href: '/app/track/dashboards', label: tPlanning('sidebar.dashboards') },
                { href: '/app/track/settings', label: tTrack('sidebar.settings') },
                { href: '/app/chat', label: tChat('sidebar.overview') },
                { href: '/app/chat/inbox', label: tChat('sidebar.inbox') },
                { href: '/app/chat/people', label: tChat('sidebar.people') },
                { href: '/app/chat/reports', label: tChat('sidebar.reports') },
                { href: '/app/chat/widgets', label: tChat('sidebar.widgets') },
                { href: '/app/chat/teams', label: tChat('sidebar.teams') },
                { href: '/app/chat/views', label: tChat('sidebar.views') },
                { href: '/app/chat/companies', label: tChat('sidebar.companies') },
                { href: '/app/chat/import', label: tChat('importer.title') },
                { href: '/app/chat/campaigns', label: tChat('sidebar.campaigns') },
                { href: '/app/flow', label: tFlow('sidebar.flows') },
                { href: '/app/flow/runs', label: tFlow('sidebar.runs') },
                { href: '/app/flow/tables', label: tFlow('sidebar.tables') },
                { href: '/app/flow/variables', label: tFlow('sidebar.variables') },
                { href: '/app/flow/credentials', label: tFlow('sidebar.credentials') },
                { href: '/app/notes', label: tNotes('sidebar.all') },
                { href: '/app/notes/clip', label: tNotes('clip.button') },
                { href: '/app/board', label: tBoard('sidebar.boards') },
                { href: '/app/board/analytics', label: tBoard('report.nav') },
                { href: '/app/agents', label: tAgents('sidebar.agents') },
                { href: '/app/robots', label: tRobots('sidebar.robots') },
                { href: '/app/robots/recorder', label: tRobots('recorder.title') },
                { href: '/app/lines/inbox', label: tGroups('sidebar.inbox') },
                { href: '/app/lines/sent', label: tGroups('sidebar.sent') },
                { href: '/app/lines/list', label: tGroups('sidebar.groups') },
                { href: '/app/lines/tickets', label: tGroups('sidebar.tickets') },
                { href: '/app/lines/tasks', label: tGroups('sidebar.tasks') },
                { href: '/app/lines/templates', label: tGroups('sidebar.templates') },
                { href: '/app/lines/broadcasts', label: tGroups('sidebar.broadcasts') },
                { href: '/app/lines/analytics', label: tGroups('sidebar.analytics') },
                { href: '/app/lines/settings', label: tGroups('sidebar.settings') },
                { href: '/app/voice', label: tVoice('nav.meetings') },
                { href: '/app/voice/dictation', label: tVoice('nav.dictation') },
                { href: '/app/voice/analytics', label: tVoice('report.nav') },
                { href: '/app/rec', label: tRec('sidebar.home') },
                { href: '/app/rec/workspace', label: tRec('sidebar.workspace') },
                { href: '/app/rec/later', label: tRec('sidebar.later') },
                { href: '/app/rec/archive', label: tRec('sidebar.archive') },
                { href: '/app/rec/new', label: tRec('sidebar.newVideo') },
                { href: '/app/talk', label: tTalk('sidebar.home') },
                { href: '/app/talk/analytics', label: tTalk('report.nav') },
                { href: '/app/design', label: tDesign('sidebar.home') },
                { href: '/app/design/templates', label: tDesign('sidebar.templates') },
                { href: '/app/design/brand', label: tDesign('sidebar.brand') },
                { href: '/app/shop', label: tShop('nav.home') },
                { href: '/app/shop/orders', label: tShop('nav.orders') },
                { href: '/app/shop/products', label: tShop('nav.products') },
                { href: '/app/shop/collections', label: tShop('nav.collections') },
                { href: '/app/shop/inventory', label: tShop('nav.inventory') },
                { href: '/app/shop/customers', label: tShop('nav.customers') },
                { href: '/app/shop/discounts', label: tShop('nav.discounts') },
                { href: '/app/shop/pages', label: tShop('nav.pages') },
                { href: '/app/shop/returns', label: tShop('returns.title') },
                { href: '/app/shop/abandoned', label: tShop('abandoned.title') },
                { href: '/app/shop/purchase-orders', label: tShop('purchasing.title') },
                { href: '/app/shop/reports', label: tShop('reports.title') },
                { href: '/app/shop/analytics', label: tShop('nav.analytics') },
                { href: '/app/pulse', label: tAnalytics('sidebar.web') },
                { href: '/app/pulse/events', label: tAnalytics('sidebar.events') },
                { href: '/app/pulse/insights', label: tAnalytics('sidebar.insights') },
                { href: '/app/pulse/dashboards', label: tAnalytics('sidebar.dashboards') },
                { href: '/app/pulse/persons', label: tAnalytics('sidebar.persons') },
                { href: '/app/pulse/cohorts', label: tAnalytics('sidebar.cohorts') },
                { href: '/app/pulse/flags', label: tAnalytics('sidebar.flags') },
                { href: '/app/pulse/experiments', label: tAnalytics('sidebar.experiments') },
                { href: '/app/pulse/actions', label: tAnalytics('sidebar.actions') },
                { href: '/app/pulse/alerts', label: tAnalytics('sidebar.alerts') },
                { href: '/app/pulse/subscriptions', label: tAnalytics('sidebar.subscriptions') },
                { href: '/app/pulse/annotations', label: tAnalytics('sidebar.annotations') },
                { href: '/app/pulse/data', label: tAnalytics('sidebar.data') },
                { href: '/app/pulse/groups', label: tAnalytics('sidebar.groups') },
                { href: '/app/pulse/replay', label: tAnalyticsReplay('sidebar.recordings') },
                { href: '/app/pulse/heatmaps', label: tAnalyticsReplay('sidebar.heatmaps') },
                { href: '/app/pulse/surveys', label: tAnalyticsMore('sidebar.surveys') },
                { href: '/app/pulse/errors', label: tAnalyticsMore('sidebar.errors') },
                { href: '/app/pulse/llm', label: tAnalyticsMore('sidebar.llm') },
                { href: '/app/pulse/sql', label: tAnalytics('sidebar.sql') },
                { href: '/app/pulse/projects', label: tAnalytics('sidebar.projects') },
                { href: '/app/analytics', label: tBi('nav.browse') },
                { href: '/app/analytics/data', label: tBi('nav.data') },
                { href: '/app/analytics/settings', label: tSide('appSettings') },
                { href: '/app/social', label: tSocial('sidebar.calendar') },
                { href: '/app/social/posts', label: tSocial('sidebar.posts') },
                { href: '/app/social/inbox', label: tSocial('sidebar.inbox') },
                { href: '/app/social/analytics', label: tSocial('sidebar.analytics') },
                { href: '/app/social/library', label: tSocial('sidebar.library') },
                { href: '/app/social/accounts', label: tSocial('sidebar.accounts') },
                { href: '/app/social/settings', label: tSocial('sidebar.settings') },
                { href: '/app/hiring', label: tHiring('nav.home') },
                { href: '/app/hiring/jobs', label: tHiring('nav.jobs') },
                { href: '/app/hiring/candidates', label: tHiring('nav.candidates') },
                { href: '/app/hiring/reports', label: tHiring('nav.reports') },
                { href: '/app/hiring/templates', label: tHiring('nav.templates') },
                { href: '/app/hiring/settings', label: tSide('appSettings') },
                { href: '/app/people', label: tPeople('nav.directory') },
                { href: '/app/people/org', label: tPeople('nav.org') },
                { href: '/app/people/time-off', label: tPeople('nav.timeOff') },
                { href: '/app/people/onboarding', label: tPeople('nav.onboarding') },
                { href: '/app/people/reviews', label: tPeople('nav.reviews') },
                { href: '/app/people/reports', label: tPeople('nav.reports') },
                { href: '/app/people/welcome', label: tPeople('nav.welcome') },
                { href: '/app/books', label: tBooks('nav.overview') },
                { href: '/app/books/invoices', label: tBooks('nav.invoices') },
                { href: '/app/books/credit-notes', label: tBooks('nav.creditNotes') },
                { href: '/app/books/bills', label: tBooks('nav.bills') },
                { href: '/app/books/recurring', label: tBooks('nav.recurring') },
                { href: '/app/books/quotes', label: tBooks('nav.quotes') },
                { href: '/app/books/batch-payments', label: tBooks('nav.batchPayments') },
                { href: '/app/books/contacts', label: tBooks('nav.contacts') },
                { href: '/app/books/items', label: tBooks('nav.items') },
                { href: '/app/books/expenses', label: tBooks('nav.expenses') },
                { href: '/app/books/purchase-orders', label: tBooks('nav.purchaseOrders') },
                { href: '/app/books/banking', label: tBooks('nav.banking') },
                { href: '/app/books/accounts', label: tBooks('nav.accounts') },
                { href: '/app/books/journal', label: tBooks('nav.journal') },
                { href: '/app/books/fixed-assets', label: tBooks('nav.fixedAssets') },
                { href: '/app/books/budgets', label: tBooks('nav.budgets') },
                { href: '/app/books/reports', label: tBooks('nav.reports') },
                { href: '/app/sign', label: tSign('nav.envelopes') },
                { href: '/app/sign/templates', label: tSign('nav.templates') },
                { href: '/app/sign/new', label: tSign('nav.new') },
                { href: '/app/forms', label: tForms('nav.forms') },
                { href: '/app/forms/new', label: tForms('nav.templates') },
                { href: '/app/forms/analytics', label: tForms('nav.analytics') },
                { href: '/app/send', label: tSend('nav.documents') },
                { href: '/app/send/spaces', label: tSend('nav.spaces') },
                { href: '/app/send/contacts', label: tSend('nav.contacts') },
                { href: '/app/send/analytics', label: tSend('nav.analytics') },
                { href: '/app/time', label: tTime('nav.timesheet') },
                { href: '/app/time/projects', label: tTime('nav.projects') },
                { href: '/app/time/approvals', label: tTime('nav.approvals') },
                { href: '/app/time/reports', label: tTime('nav.reports') },
                { href: '/app/inbox', label: tInbox('nav.inbox') },
                { href: '/app/inbox/v/reply', label: tInbox('nav.reply') },
                { href: '/app/inbox/v/waiting', label: tInbox('nav.waiting') },
                { href: '/app/inbox/v/snoozed', label: tInbox('nav.snoozed') },
                { href: '/app/inbox/v/scheduled', label: tInbox('nav.scheduled') },
                { href: '/app/inbox/v/drafts', label: tInbox('nav.drafts') },
                { href: '/app/inbox/v/sent', label: tInbox('nav.sent') },
                { href: '/app/inbox/v/done', label: tInbox('nav.done') },
                { href: '/app/inbox/v/removed', label: tInbox('nav.removed') },
                { href: '/app/inbox/shared', label: tInbox('nav.shared') },
                { href: '/app/inbox/analytics', label: tInbox('nav.analytics') },
                { href: '/app/calls', label: tCalls('nav.library') },
                { href: '/app/calls/upcoming', label: tCalls('nav.upcoming') },
                { href: '/app/calls/deals', label: tCalls('nav.deals') },
                { href: '/app/calls/ask', label: tCalls('nav.ask') },
                { href: '/app/calls/analytics', label: tCalls('nav.analytics') },
                { href: '/app/crew', label: tCrew('nav.workspaces') },
                { href: '/app/crew/tasks', label: tCrew('nav.tasks') },
                { href: '/app/crew/t', label: tCrew('nav.tasks') },
                { href: '/app/relay', label: tRelay('nav.overview') },
                { href: '/app/relay/keys', label: tRelay('nav.keys') },
                { href: '/app/relay/playground', label: tRelay('nav.playground') },
                { href: '/app/relay/webhooks', label: tRelay('nav.webhooks') },
                { href: '/app/relay/logs', label: tRelay('nav.logs') },
                { href: '/app/fleet', label: tFleet('nav.now') },
                { href: '/app/fleet/chats', label: tFleet('nav.chats') },
                { href: '/app/fleet/prs', label: tFleet('nav.prs') },
                { href: '/app/fleet/deploys', label: tFleet('nav.deploys') },
                { href: '/app/assistant', label: tSide('assistant') },
                { href: '/app/download', label: tSide('downloadDesktop') },
              ]}
            />
          }
          labels={{
            search: tSide('search'),
            new: tSide('new'),
            backToSite: tSide('backToSite'),
            docsSite: tSide('docs'),
            soon: tSide('soon'),
            preview: tSide('preview'),
            comingSoon: tSide('comingSoon'),
            disabledApps: tSide('disabledApps'),
            disabledAppsHint: tSide('disabledAppsHint'),
            signOut: tSide('signOut'),
            records: tSide('records'),
            activity: tSide('activity'),
            insights: tSide('insights'),
            yourApps: tSide('yourApps'),
            linksSection: tSide('linksSection'),
            workspace: tSide('workspace'),
            settings: tSide('settings'),
            importData: tSide('import'),
            appSettings: tSide('appSettings'),
            platformHome: tSide('platformHome'),
            assistant: tSide('assistant'),
            apps: tSide('apps'),
            featured: tSide('featured'),
            moreApps: tSide('moreApps'),
            otherApps: tSide('otherApps'),
            categories: {
              sell: tCat('sell.title'),
              support: tCat('support.title'),
              automate: tCat('automate.title'),
              build: tCat('build.title'),
              run: tCat('run.title'),
              daily: tCat('daily.title'),
            },
            platform: tSide('platform'),
            collapse: tSide('collapse'),
            expand: tSide('expand'),
            menu: tSide('menu'),
            newContact: tSide('newContact'),
            newCompany: tSide('newCompany'),
            newDeal: tSide('newDeal'),
            newTask: tSide('newTask'),
            newLink: tSide('newLink'),
            newDocPage: tSide('newDocPage'),
            newEventType: tSide('newEventType'),
            newProject: tSide('newProject'),
            newWidget: tSide('newWidget'),
            newFlow: tSide('newFlow'),
            newAgent: tSide('newAgent'),
            newRobot: tSide('newRobot'),
            newGroup: tSide('newGroup'),
            newChat: tSide('newChat'),
            team: tSide('team'),
            link: {
              overview: tLink('tabs.overview'),
              links: tLink('tabs.links'),
              new: tLink('tabs.new'),
              bio: tLink('tabs.bio'),
              analytics: tLink('tabs.analytics'),
              bulk: tLink('bulk.title'),
              domains: tSide('linkDomains'),
            },
            crm: {
              overview: tCrm('tabs.overview'),
              workspace: tCrm('tabs.workspace'),
              contacts: tCrm('tabs.contacts'),
              companies: tCrm('tabs.companies'),
              deals: tCrm('tabs.deals'),
              tasks: tCrm('tabs.tasks'),
              meetings: tCrm('tabs.meetings'),
              calls: tCrm('tabs.calls'),
              lists: tCrm('tabs.lists'),
              leads: tCrm('tabs.leads'),
              tickets: tCrm('tabs.tickets'),
              objects: tCrm('tabs.objects'),
              reports: tCrm('tabs.reports'),
              dashboards: tCrm('tabs.dashboards'),
              forecast: tCrm('tabs.forecast'),
              analytics: tCrm('tabs.analytics'),
              workflows: tCrm('tabs.workflows'),
              settings: tCrm('tabs.crmSettings'),
              sequences: tCrm('tabs.sequences'),
              playbooks: tCrm('tabs.playbooks'),
              templates: tCrm('tabs.templates'),
              products: tCrm('tabs.products'),
              quotes: tCrm('tabs.quotes'),
              forms: tCrm('tabs.forms'),
              documents: tCrm('tabs.documents'),
              videos: tCrm('tabs.videos'),
              trash: tCrm('tabs.trash'),
              agents: tCrm('tabs.agents'),
              askAi: tCrm('ai.assistant.open'),
            },
            docs: {
              pages: tDocs('sidebar.pages'),
              templates: tSide('docsTemplates'),
              trash: tDocs('trash.title'),
              askAi: tDocs('ask.open'),
              analytics: tDocs('report.nav'),
            },
            calendar: {
              overview: tCalendar('sidebar.overview'),
              eventTypes: tCalendar('sidebar.eventTypes'),
              bookings: tCalendar('sidebar.bookings'),
              routing: tCalendar('sidebar.routing'),
              availability: tCalendar('sidebar.availability'),
              analytics: tCalendar('sidebar.analytics'),
              settings: tCalendar('sidebar.settings'),
              polls: tCalendar('sidebar.polls'),
            },
            track: {
              newIssue: tTrack('sidebar.newIssue'),
              newPlan: tTrack('sidebar.newPlan'),
              newTeam: tTrack('sidebar.newTeam'),
              overview: tTrack('sidebar.overview'),
              myTasks: tTrack('sidebar.myTasks'),
              drafts: tTrack('sidebar.drafts'),
              projects: tTrack('sidebar.projects'),
              issues: tTrack('sidebar.issues'),
              cycles: tTrack('sidebar.cycles'),
              settings: tTrack('sidebar.settings'),
              inbox: tTrack('sidebar.inbox'),
              planning: tPlanning('sidebar.planning'),
              plans: tPlanning('sidebar.plans'),
              initiatives: tPlanning('sidebar.initiatives'),
              updates: tPlanning('sidebar.updates'),
              roadmap: tPlanning('sidebar.roadmap'),
              analytics: tPlanning('sidebar.analytics'),
              insights: tPlanning('sidebar.insights'),
              dashboards: tPlanning('sidebar.dashboards'),
              customers: tTrack('sidebar.customers'),
              releases: tTrack('sidebar.releases'),
              forms: tTrack('sidebar.forms'),
              workspace: tTrack('sidebar.workspace'),
              yourTeams: tTrack('sidebar.yourTeams'),
              more: tTrack('sidebar.more'),
            },
            chat: {
              overview: tChat('sidebar.overview'),
              inbox: tChat('sidebar.inbox'),
              people: tChat('sidebar.people'),
              reports: tChat('sidebar.reports'),
              settings: tChat('sidebar.settings'),
              teams: tChat('sidebar.teams'),
              views: tChat('sidebar.views'),
              companies: tChat('sidebar.companies'),
              campaigns: tChat('sidebar.campaigns'),
            },
            flow: {
              flows: tFlow('sidebar.flows'),
              runs: tFlow('sidebar.runs'),
              tables: tFlow('sidebar.tables'),
              variables: tFlow('sidebar.variables'),
              credentials: tFlow('sidebar.credentials'),
            },
            notes: { all: tNotes('sidebar.all'), newNote: tNotes('actions.newNote'), clip: tNotes('clip.button') },
            board: { boards: tBoard('sidebar.boards'), newBoard: tBoard('list.new'), analytics: tBoard('report.nav') },
            agents: {
              agents: tAgents('sidebar.agents'),
            },
            robots: {
              robots: tRobots('sidebar.robots'),
              recorder: tRobots('recorder.title'),
            },
            groups: {
              inbox: tGroups('sidebar.inbox'),
              groups: tGroups('sidebar.groups'),
              contacts: tGroups('sidebar.contacts'),
              tickets: tGroups('sidebar.tickets'),
              tasks: tGroups('sidebar.tasks'),
              templates: tGroups('sidebar.templates'),
              broadcasts: tGroups('sidebar.broadcasts'),
              analytics: tGroups('sidebar.analytics'),
              settings: tGroups('sidebar.settings'),
              drafts: tGroups('sidebar.drafts'),
              sent: tGroups('sidebar.sent'),
            },
            voice: { meetings: tVoice('nav.meetings'), dictation: tVoice('nav.dictation'), newMeeting: tVoice('meetings.new'), analytics: tVoice('report.nav') },
            rec: { home: tRec('sidebar.home'), workspace: tRec('sidebar.workspace'), newVideo: tRec('sidebar.newVideo'), later: tRec('sidebar.later'), archive: tRec('sidebar.archive') },
            talk: { home: tTalk('sidebar.home'), analytics: tTalk('report.nav') },
            design: { home: tDesign('sidebar.home'), templates: tDesign('sidebar.templates'), brand: tDesign('sidebar.brand'), newDesign: tDesign('sidebar.newDesign') },
            shop: {
              home: tShop('nav.home'),
              orders: tShop('nav.orders'),
              products: tShop('nav.products'),
              collections: tShop('nav.collections'),
              inventory: tShop('nav.inventory'),
              customers: tShop('nav.customers'),
              discounts: tShop('nav.discounts'),
              pages: tShop('nav.pages'),
              analytics: tShop('nav.analytics'),
              store: tShop('nav.store'),
              newProduct: tShop('products.new'),
            },
            bi: { browse: tBi('nav.browse'), data: tBi('nav.data'), newQuestion: tBi('nav.newQuestion'), newSql: tBi('nav.newSql'), newDashboard: tBi('nav.newDashboard') },
            analytics: {
              web: tAnalytics('sidebar.web'),
              events: tAnalytics('sidebar.events'),
              insights: tAnalytics('sidebar.insights'),
              dashboards: tAnalytics('sidebar.dashboards'),
              persons: tAnalytics('sidebar.persons'),
              cohorts: tAnalytics('sidebar.cohorts'),
              flags: tAnalytics('sidebar.flags'),
              experiments: tAnalytics('sidebar.experiments'),
              actions: tAnalytics('sidebar.actions'),
              alerts: tAnalytics('sidebar.alerts'),
              subscriptions: tAnalytics('sidebar.subscriptions'),
              annotations: tAnalytics('sidebar.annotations'),
              data: tAnalytics('sidebar.data'),
              groups: tAnalytics('sidebar.groups'),
              recordings: tAnalyticsReplay('sidebar.recordings'),
              heatmaps: tAnalyticsReplay('sidebar.heatmaps'),
              surveys: tAnalyticsMore('sidebar.surveys'),
              errors: tAnalyticsMore('sidebar.errors'),
              llm: tAnalyticsMore('sidebar.llm'),
              sql: tAnalytics('sidebar.sql'),
              projects: tAnalytics('sidebar.projects'),
              newInsight: tAnalytics('sidebar.newInsight'),
            },
            social: {
              calendar: tSocial('sidebar.calendar'),
              posts: tSocial('sidebar.posts'),
              inbox: tSocial('sidebar.inbox'),
              analytics: tSocial('sidebar.analytics'),
              library: tSocial('sidebar.library'),
              accounts: tSocial('sidebar.accounts'),
              settings: tSocial('sidebar.settings'),
              newPost: tSocial('sidebar.newPost'),
            },
            hiring: {
              home: tHiring('nav.home'),
              jobs: tHiring('nav.jobs'),
              candidates: tHiring('nav.candidates'),
              reports: tHiring('nav.reports'),
              templates: tHiring('nav.templates'),
              careers: tHiring('nav.careers'),
              newJob: tHiring('jobs.new'),
            },
            people: {
              directory: tPeople('nav.directory'),
              org: tPeople('nav.org'),
              timeOff: tPeople('nav.timeOff'),
              onboarding: tPeople('nav.onboarding'),
              reviews: tPeople('nav.reviews'),
              reports: tPeople('nav.reports'),
              welcome: tPeople('nav.welcome'),
              newPerson: tPeople('directory.add'),
            },
            send: { documents: tSend('nav.documents'), spaces: tSend('nav.spaces'), newDocument: tSend('nav.new'), analytics: tSend('nav.analytics'), contacts: tSend('nav.contacts') },
            inbox: {
              inbox: tInbox('nav.inbox'),
              reply: tInbox('nav.reply'),
              waiting: tInbox('nav.waiting'),
              internal: tInbox('nav.internal'),
              snoozed: tInbox('nav.snoozed'),
              scheduled: tInbox('nav.scheduled'),
              drafts: tInbox('nav.drafts'),
              sent: tInbox('nav.sent'),
              done: tInbox('nav.done'),
              compose: tInbox('nav.compose'),
              analytics: tInbox('nav.analytics'),
              contacts: tInbox('nav.contacts'),
              shared: tInbox('nav.shared'),
            },
            time: { timesheet: tTime('nav.timesheet'), projects: tTime('nav.projects'), approvals: tTime('nav.approvals'), reports: tTime('nav.reports'), track: tTime('nav.track') },
            relay: { overview: tRelay('nav.overview'), keys: tRelay('nav.keys'), playground: tRelay('nav.playground'), webhooks: tRelay('nav.webhooks'), logs: tRelay('nav.logs'), newKey: tRelay('nav.newKey') },
            crew: { tasks: tCrew('nav.tasks'), newTask: tCrew('nav.newTask'), workspaces: tCrew('nav.workspaces'), newWorkspace: tCrew('nav.newWorkspace') },
            fleet: { now: tFleet('nav.now'), chats: tFleet('nav.chats'), prs: tFleet('nav.prs'), deploys: tFleet('nav.deploys'), connect: tFleet('nav.connect') },
            calls: { library: tCalls('nav.library'), upcoming: tCalls('nav.upcoming'), deals: tCalls('nav.deals'), ask: tCalls('nav.ask'), newCall: tCalls('nav.new'), analytics: tCalls('nav.analytics') },
            forms: { forms: tForms('nav.forms'), templates: tForms('nav.templates'), newForm: tForms('list.new'), analytics: tForms('nav.analytics') },
            books: {
              overview: tBooks('nav.overview'),
              sales: tBooks('nav.sales'),
              invoices: tBooks('nav.invoices'),
              creditNotes: tBooks('nav.creditNotes'),
              recurring: tBooks('nav.recurring'),
              quotes: tBooks('nav.quotes'),
              batchPayments: tBooks('nav.batchPayments'),
              purchases: tBooks('nav.purchases'),
              bills: tBooks('nav.bills'),
              expenses: tBooks('nav.expenses'),
              purchaseOrders: tBooks('nav.purchaseOrders'),
              contacts: tBooks('nav.contacts'),
              items: tBooks('nav.items'),
              banking: tBooks('nav.banking'),
              accounting: tBooks('nav.accounting'),
              accounts: tBooks('nav.accounts'),
              journal: tBooks('nav.journal'),
              fixedAssets: tBooks('nav.fixedAssets'),
              budgets: tBooks('nav.budgets'),
              reports: tBooks('nav.reports'),
              newInvoice: tBooks('docs.invoice.new'),
            },
            sign: {
              home: tSign('nav.envelopes'),
              templates: tSign('nav.templates'),
              newEnvelope: tSign('nav.new'),
            },
            notifications: {
              title: tTrack('notifications.title'),
              markRead: tTrack('notifications.markRead'),
              markAllRead: tTrack('notifications.markAllRead'),
              empty: tTrack('notifications.empty'),
              loading: tTrack('notifications.loading'),
              loadError: tTrack('notifications.loadError'),
              text: {
                someone: tTrack('inbox.someone'),
                untitled: tTrack('notifications.untitled'),
                mentionedYou: tTrack.raw('activity.mentionedYou') as string,
                assignedYou: tTrack.raw('activity.assignedYou') as string,
                commentedOn: tTrack.raw('activity.commentedOn') as string,
                changedStatus: tTrack.raw('activity.changedStatus') as string,
                updatedIssue: tTrack.raw('activity.updatedIssue') as string,
                reactedTo: tTrack.raw('activity.reactedTo') as string,
                reactedToMany: tTrack.raw('activity.reactedToMany') as string,
                reminderFor: tTrack.raw('inboxSnooze.reminderFor') as string,
                planUpdate: tPlanning.raw('notify.planUpdate') as string,
                planComment: tPlanning.raw('notify.planComment') as string,
                planReminder: tPlanning.raw('notify.planReminder') as string,
                docMention: tTrack.raw('notifications.docMention') as string,
                docCommentMention: tTrack.raw('notifications.docCommentMention') as string,
                docCommentReply: tTrack.raw('notifications.docCommentReply') as string,
                docShared: tTrack.raw('notifications.docShared') as string,
                noteAccessRequest: tTrack.raw('notifications.noteAccessRequest') as string,
                noteTaskAssigned: tTrack.raw('notifications.noteTaskAssigned') as string,
                noteTaskDue: tTrack.raw('notifications.noteTaskDue') as string,
                noteTransfer: tTrack.raw('notifications.noteTransfer') as string,
                chatMessage: tTrack.raw('notifications.chatMessage') as string,
                docConflict: tTrack.raw('notifications.docConflict') as string,
                boardMention: tTrack.raw('notifications.boardMention') as string,
                boardReply: tTrack.raw('notifications.boardReply') as string,
                trackKinds: {
                  triage_owner: tTriage.raw('notifications.triage_owner') as string,
                  sla_risk: tTriage.raw('notifications.sla_risk') as string,
                  sla_breach: tTriage.raw('notifications.sla_breach') as string,
                  agent_update: tTriage.raw('notifications.agent_update') as string,
                  due_tomorrow: tTriage.raw('notifications.due_tomorrow') as string,
                  due_today: tTriage.raw('notifications.due_today') as string,
                  overdue: tTriage.raw('notifications.overdue') as string,
                  unblocked: tTriage.raw('notifications.unblocked') as string,
                  blocked: tTriage.raw('notifications.blocked') as string,
                },
                groupsMention: tTrack.raw('notifications.groupsMention') as string,
                groupsAssigned: tTrack.raw('notifications.groupsAssigned') as string,
                groupsAutoAssigned: tTrack.raw('notifications.groupsAutoAssigned') as string,
                recView: tRec.raw('notifications.view') as string,
                recComment: tRec.raw('notifications.comment') as string,
                recReaction: tRec.raw('notifications.reaction') as string,
                recComments: tRec.raw('notifications.comments') as string,
                designComment: tDesign.raw('notifications.comment') as string,
                designShare: tDesign.raw('notifications.share') as string,
                socialApproval: tSocial.raw('notifications.approval') as string,
                socialApproved: tSocial.raw('notifications.approved') as string,
                socialRejected: tSocial.raw('notifications.rejected') as string,
                socialFailed: tSocial.raw('notifications.failed') as string,
                socialPartial: tSocial.raw('notifications.partial') as string,
                socialAssigned: tSocial.raw('notifications.assigned') as string,
              },
            },
          }}
        />
        <RouterNudge />
        <IntentPrefetch />
        <div className="app-main-scroll">
          <Suspense fallback={null}>
            <NavProgress />
          </Suspense>
          <main className="app-content">
            {user.workspace && (
              <WorkspaceGuard
                workspaceId={user.workspace.id}
                workspaceName={user.workspace.name}
                labels={{
                  title: tGuard('guardTitle'),
                  switched: tGuard.raw('guardSwitched') as string,
                  gone: tGuard.raw('guardGone') as string,
                  switchBack: tGuard.raw('guardSwitchBack') as string,
                  reload: tGuard('guardStay'),
                  home: tGuard('guardHome'),
                  switchError: tGuard('guardSwitchError'),
                  close: tGuard('guardClose'),
                }}
              />
            )}
            {previewApp && <PreviewBanner app={previewApp} locale={locale} />}
            <DesktopUpdateBanner />
            {children}
          </main>
        </div>
        <CommandSearch allowedApps={allowedApps} staff={staff} userId={real.id} workspaceId={user.id} />
        {/* Marca el ajuste que pidió la búsqueda de Ajustes (#setting-<ancla>). */}
        <Suspense fallback={null}>
          <SettingHighlighter />
        </Suspense>
        {/* Asistente de la plataforma: ⌘J o el botón de la banda, en toda la app. */}
        <AssistantPanel />
        {/* Un solo menú abierto a la vez también para los menús que no usan lib/ui/layers.ts. */}
        <MenuLayerGuard />
        <KeyboardViewport />
        {/* Dictado en toda la app y avisos de reunión: solo para quien tiene Voice en este workspace. */}
        {userCanUseApp(user, 'voice') && (
          <>
            <DictationHost />
            <MeetingReminders owner={`${user.actingUser?.id ?? user.id}:${user.id}`} />
          </>
        )}
        <TimezoneCookie serverTz={serverTz} />
        <SpeedBeacon />
        <Suspense fallback={null}>
          <ActiveTabIntoView />
        </Suspense>
        {supportId && (
          <SupportIdentify
            email={supportEmail}
            name={user.actingUser?.name ?? user.name ?? null}
            userHash={supportUserHash}
          />
        )}
      </div>
      </RecorderProvider>
      </LookProvider>
      </ThemeProvider>
    </ClientMessages>
  );
}
