import type { TourDef } from './index';

/**
 * Tour del CRM (contactos, empresas y negocios, como HubSpot). Textos en
 * common.json › tour.crm. Pensado para un equipo que viene de HubSpot.
 * Arranca en el resumen (/app/crm, adonde lleva el lanzador) o en una de las
 * tres listas. "Abrí un registro" (clic en el grupo del lateral) lleva a la
 * lista; "abrí Negocios" (clic en el lateral) lleva al tablero; abrir un
 * negocio (clic en la tarjeta) abre la vista previa. El motor sigue montado en
 * el layout del CRM al cambiar de página.
 * Anclajes `data-tour`:
 *   crm-records      components/app/sidebar-nav.ts (grupo Registros del lateral)
 *   crm-views        components/crm/ViewTabs.tsx (pestañas de vistas guardadas)
 *   crm-filters      components/crm/{Contacts,Company,Deals}Filters.tsx (filtros rápidos)
 *   crm-dashboards   components/app/sidebar-nav.ts (Dashboards en el lateral)
 *   crm-settings     components/app/sidebar-nav.ts (Ajustes del CRM en el lateral)
 *   crm-deals        components/app/sidebar-nav.ts (Negocios en el lateral)
 *   crm-board-stage  components/crm/DealsBoard.tsx (la primera etapa del tablero)
 *   crm-deal-card    components/crm/DealsBoard.tsx (la primera tarjeta del tablero)
 *   crm-record-name  components/crm/RecordNameCell.tsx (el nombre en la primera fila de una lista)
 *   crm-preview      components/crm/RecordPreview.tsx (la vista previa al costado)
 *   crm-record-about app/[locale]/app/crm/{contacts,deals}/[id]/page.tsx (propiedades de la ficha)
 *   crm-record-props-tab components/crm/RecordShell.tsx (pestaña Propiedades de la ficha angosta)
 * Vistas: la de equipo suma compartirlas. Ajustes, solo quien administra. En
 * el teléfono el lateral es un cajón: sus pasos se saltean, el nombre de un
 * contacto abre la ficha (no la vista previa) y el paso de la vista previa
 * señala la pestaña Propiedades (en la ficha angosta las tarjetas de
 * propiedades van en esa pestaña, no en el Resumen).
 */
export const CRM_TOUR = {
  key: 'crm',
  startPath: '/app/crm',
  startPattern: /^\/app\/crm\/(?:contacts|companies|deals)$/,
  paths: ['/app/crm'],
  steps: [
    { id: 'intro', askAudience: true },
    { id: 'records', targets: ['crm-records'], advanceOn: 'click' },
    { id: 'views', targets: ['crm-views'], audience: 'solo' },
    { id: 'viewsTeam', targets: ['crm-views'], audience: 'team' },
    { id: 'filters', targets: ['crm-filters'] },
    { id: 'dashboards', targets: ['crm-dashboards'] },
    { id: 'settings', targets: ['crm-settings'], adminOnly: true },
    { id: 'deals', targets: ['crm-deals'], advanceOn: 'click' },
    { id: 'board', targets: ['crm-board-stage'] },
    { id: 'openRecord', targets: ['crm-deal-card', 'crm-record-name'], advanceOn: 'click' },
    { id: 'preview', targets: ['crm-preview', 'crm-record-about', 'crm-record-props-tab'] },
    { id: 'done' },
  ],
} as const satisfies TourDef;
