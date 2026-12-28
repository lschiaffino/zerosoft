import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-06-0613-track-support-sidebar-apps',
  date: '2026-12-06',
  title: {
    en: 'Track: issues from the Zendesk and Intercom sidebars',
    es: 'Track: issues desde el sidebar de Zendesk y de Intercom',
    pt: 'Track: issues a partir da barra lateral do Zendesk e do Intercom',
  },
  items: [
    {
      product: 'track',
      en: 'A Zendesk ticket and an Intercom conversation show their Track issues with the status in the sidebar, and agents create an issue, link an existing one by ID or link, or unlink one without leaving the ticket. Download the Zendesk app from Track › Settings › Integrations › Zendesk and upload it as a private app; for Intercom, paste the URL from the same page in your app’s Canvas Kit settings.',
      es: 'Un ticket de Zendesk y una conversación de Intercom muestran sus issues de Track con el estado en el sidebar, y el equipo de soporte crea un issue, vincula uno existente por ID o link, o desvincula uno sin salir del ticket. La app de Zendesk se descarga desde Track › Ajustes › Integraciones › Zendesk y se sube como app privada; para Intercom, pegá la URL de la misma página en los ajustes de Canvas Kit de tu app.',
      pt: 'Um ticket do Zendesk e uma conversa do Intercom mostram os issues do Track com o status na barra lateral, e a equipe de suporte cria um issue, vincula um existente por ID ou link, ou desvincula um sem sair do ticket. O app do Zendesk é baixado em Track › Configurações › Integrações › Zendesk e enviado como app privado; para o Intercom, cole a URL da mesma página nas configurações de Canvas Kit do seu app.',
    },
    {
      product: 'track',
      en: 'A ticket can now have several issues, and pasting its link in a second issue no longer moves it away from the first. Each ticket gets one internal note when an issue is completed or cancelled. The API has /api/v1/track/tickets for your own integrations.',
      es: 'Un ticket ahora puede tener varios issues, y pegar su link en un segundo issue ya no se lo saca al primero. Cada ticket recibe una sola nota interna cuando un issue se completa o se cancela. La API suma /api/v1/track/tickets para tus propias integraciones.',
      pt: 'Um ticket agora pode ter vários issues, e colar o link dele em um segundo issue não o tira mais do primeiro. Cada ticket recebe uma única nota interna quando um issue é concluído ou cancelado. A API ganhou /api/v1/track/tickets para as suas próprias integrações.',
    },
  ],
} satisfies ChangelogEntry;
