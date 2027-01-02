import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-02-0954-wa-status',
  date: '2027-01-02',
  title: {
    en: 'WhatsApp Status in Lines and Inbox',
    es: 'Estados de WhatsApp en Lines e Inbox',
    pt: 'Status do WhatsApp no Lines e no Inbox',
  },
  items: [
    {
      product: 'groups',
      en: 'Status in the sidebar shows the status updates (text, photo and video) your contacts post on WhatsApp, for 24 hours, like WhatsApp Web: Recent and Viewed, and a full screen viewer with progress bars, pause, previous and next (also with the arrow keys) and Esc to close. The + posts a text status from one of your lines.',
      es: 'Estados en el sidebar muestra los estados (texto, foto y video) que tus contactos publican en WhatsApp, durante 24 horas, como en WhatsApp Web: Recientes y Vistos, y un visor a pantalla completa con barras de avance, pausa, anterior y siguiente (también con las flechas) y Esc para cerrar. El + publica un estado de texto desde una de tus líneas.',
      pt: 'Status na barra lateral mostra os status (texto, foto e vídeo) que seus contatos publicam no WhatsApp, por 24 horas, como no WhatsApp Web: Recentes e Vistos, e um visualizador em tela cheia com barras de progresso, pausa, anterior e próximo (também com as setas) e Esc para fechar. O + publica um status de texto a partir de uma das suas linhas.',
    },
    {
      product: 'inbox',
      en: 'The same Status view in Inbox, with the status updates from the contacts of your WhatsApp accounts and a text status of your own.',
      es: 'La misma vista de Estados en Inbox, con los estados de los contactos de tus cuentas de WhatsApp y un estado de texto propio.',
      pt: 'A mesma tela de Status no Inbox, com os status dos contatos das suas contas de WhatsApp e um status de texto seu.',
    },
  ],
} satisfies ChangelogEntry;
