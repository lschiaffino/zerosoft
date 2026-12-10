import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-10-wa-message-menu-order',
  date: '2026-12-10',
  title: {
    en: 'Lines and Inbox: the same message menu in both',
    es: 'Lines e Inbox: el mismo menú del mensaje en las dos',
    pt: 'Lines e Inbox: o mesmo menu da mensagem nos dois',
  },
  items: [
    {
      product: 'groups',
      en: 'The menu of a message (arrow, right click or long press) now has the same order in Lines and Inbox: Reply, React, Star, Pin, Forward, Copy, then Reply privately and Message the sender in groups, then Report, Delete and Select. Before, Inbox showed Select above Report and Lines said Copy text.',
      es: 'El menú de un mensaje (la flecha, el clic derecho o el toque largo) tiene ahora el mismo orden en Lines e Inbox: Responder, Reaccionar, Destacar, Fijar, Reenviar, Copiar, después Responder en privado y Enviar mensaje a quien lo mandó en grupos, y al final Reportar, Eliminar y Seleccionar. Antes Inbox mostraba Seleccionar arriba de Reportar y Lines decía Copiar texto.',
      pt: 'O menu de uma mensagem (a seta, o clique direito ou o toque longo) agora tem a mesma ordem no Lines e no Inbox: Responder, Reagir, Favoritar, Fixar, Encaminhar, Copiar, depois Responder em particular e Enviar mensagem para quem mandou em grupos, e no fim Denunciar, Apagar e Selecionar. Antes o Inbox mostrava Selecionar acima de Denunciar e o Lines dizia Copiar texto.',
    },
    {
      product: 'inbox',
      en: 'In a WhatsApp chat, the message menu follows the same order as in Lines, with Select at the end, after Delete.',
      es: 'En un chat de WhatsApp, el menú del mensaje sigue el mismo orden que en Lines, con Seleccionar al final, después de Eliminar.',
      pt: 'Numa conversa do WhatsApp, o menu da mensagem segue a mesma ordem do Lines, com Selecionar no fim, depois de Apagar.',
    },
  ],
} satisfies ChangelogEntry;
