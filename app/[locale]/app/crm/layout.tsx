import { Suspense, type ReactNode } from 'react';
import type { Metadata } from 'next';
import ClientMessages from '@/components/i18n/ClientMessages';
import CrmObjectsBranch from '@/components/crm/CrmObjectsBranch';
import OfflineSync from '@/components/crm/OfflineSync';
import CallDock from '@/components/crm/CallDock';
import CrmSettingsLive from '@/components/crm/CrmSettingsLive';
import AppTour from '@/components/tour/AppTour';
import '@/styles/crm.css';
import '@/styles/import-shared.css';
import '@/styles/crm-records.css';
import '@/styles/crm-record-layout.css';
import '@/styles/crm-list-hs.css';
import '@/styles/crm-timeline.css';
import '@/styles/crm-ai.css';
import '@/styles/crm-layouts.css';
import '@/styles/track-triage.css';
// Notas con formato y comentarios (C1): el editor y la lectura de markdown de Track.
import '@/styles/track.css';
import '@/styles/track-ux.css';
import '@/styles/track-editor.css';
import CrmAssistant from '@/components/crm/CrmAssistant';
import { CrmViewerProvider } from '@/components/crm/CrmViewer';
import { getCurrentUser, isWorkspaceAdmin, realUserId } from '@/lib/session';
import { listOptionSets } from '@/lib/crm-property-options';
import { propertyLabelOverrides } from '@/lib/crm-property-labels';
import { settingsSignature } from '@/lib/crm-live';
import { sessionFieldViewer } from '@/lib/crm-field-perms';
import '@/styles/crm-reports.css';
import '@/styles/crm-dashboards.css';

/** Instalable en iOS desde "Agregar a inicio" (el manifest sale de app/manifest.ts). */
export const metadata: Metadata = {
  appleWebApp: { capable: true, title: 'zerosoft', statusBarStyle: 'default' },
};

/** CRM: sus hojas de estilos, los textos de sus componentes cliente, el modo offline, las llamadas desde el navegador y el tour guiado. */
export default async function CrmLayout(props: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await props.params;
  const user = await getCurrentUser();
  // Opciones de las propiedades del workspace y los nombres propios de las de fábrica, para el cliente.
  // Y la firma de esos nombres, para que las pestañas tomen en vivo los cambios (lib/crm-live.ts).
  const [options, labelOverrides, labelsSig] = user
    ? await Promise.all([
        listOptionSets(user.id).catch(() => undefined),
        propertyLabelOverrides(user.id).catch(() => undefined),
        settingsSignature(sessionFieldViewer(user)).catch(() => undefined),
      ])
    : [undefined, undefined, undefined];
  return (
    <ClientMessages locale={locale} namespaces={['crm', 'crmStage', 'trackTriage.customers', 'track.ux.editor']} overrides={labelOverrides}>
      <Suspense fallback={null}>
        <OfflineSync />
      </Suspense>
      <CrmViewerProvider isAdmin={!!user && isWorkspaceAdmin(user)} personId={user ? realUserId(user) : ''} options={options} labels={labelOverrides}>
        <CrmObjectsBranch />
        {props.children}
        <CrmAssistant />
      </CrmViewerProvider>
      <CallDock />
      {user && <CrmSettingsLive initial={labelsSig} />}
      {/* Tour guiado del CRM (lib/tours/crm.ts): la primera vez, y desde el menú de la cuenta. */}
      <Suspense fallback={null}>
        <AppTour tour="crm" />
      </Suspense>
    </ClientMessages>
  );
}
