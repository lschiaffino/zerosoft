import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-09-0236-track-view-subscriptions-slack',
  date: '2026-12-09',
  title: {
    en: 'Track: views you follow can also notify you in Slack',
    es: 'Track: las vistas que seguís también pueden avisarte en Slack',
    pt: 'Track: as visualizações que você segue também podem avisar no Slack',
  },
  items: [
    {
      product: 'track',
      en: 'When you follow a saved view, a new Slack button appears next to its bell in the views menu. Turn it on and, when an issue enters that view, the Inbox notification also reaches you as a Slack direct message, with the issue title and a button to open it. You choose it view by view. It uses the Slack messages you set up in Track settings, Notifications, so you need those turned on and your Slack account confirmed. Before sending, Track checks again that you still follow the view with Slack on and that you can still see the issue.',
      es: 'Cuando seguís una vista guardada, en el menú de vistas aparece un botón de Slack al lado de la campana. Si lo prendés, cuando un issue entra a esa vista el aviso del Inbox también te llega como mensaje directo de Slack, con el título del issue y un botón para abrirlo. Se elige vista por vista. Usa los mensajes de Slack que configurás en Ajustes de Track, Avisos, así que tienen que estar prendidos y tu cuenta de Slack confirmada. Antes de mandarlo, Track vuelve a mirar que sigas la vista con Slack prendido y que todavía puedas ver el issue.',
      pt: 'Quando você segue uma visualização salva, aparece um botão do Slack ao lado do sino no menu de visualizações. Se você ativar, quando um issue entra nessa visualização o aviso da Inbox também chega como mensagem direta no Slack, com o título do issue e um botão para abri-lo. Você escolhe visualização por visualização. Usa as mensagens do Slack que você configura nas Configurações do Track, Avisos, então elas precisam estar ativas e sua conta do Slack confirmada. Antes de enviar, o Track confere de novo que você segue a visualização com o Slack ativo e que ainda pode ver o issue.',
    },
  ],
} satisfies ChangelogEntry;
