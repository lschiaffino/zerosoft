import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-08-1611-track-view-subscriptions',
  date: '2026-12-08',
  title: {
    en: 'Track: subscribe to a saved view',
    es: 'Track: suscribirse a una vista guardada',
    pt: 'Track: inscrever-se em uma visualização salva',
  },
  items: [
    {
      product: 'track',
      en: 'You can follow a saved view, like in Linear: open the views menu and click the bell next to it, or press Cmd+K with the view open. When an issue enters the view, because someone creates it or changes it so it matches the filters, you get a notification in the Track Inbox that names the view. It works for team views and for views of the Issues, My issues and project lists, shared ones included. You only hear about issues you can see, never about your own changes, and an issue that is already waiting unread in your Inbox does not notify twice. If you get Track notifications by email, right away or as a daily summary, these come that way too.',
      es: 'Ahora se puede seguir una vista guardada, como en Linear: abrí el menú de vistas y tocá la campana al lado, o apretá Cmd+K con la vista abierta. Cuando un issue entra a la vista, porque alguien lo crea o lo cambia y pasa a cumplir los filtros, te llega un aviso al Inbox de Track que dice qué vista. Funciona con las vistas de un team y con las de las listas Issues, My issues y de un project, también las compartidas. Solo avisa de issues que podés ver, nunca de tus propios cambios, y un issue que ya espera sin leer en tu Inbox no avisa dos veces. Si recibís los avisos de Track por email, al momento o en el resumen diario, estos también llegan así.',
      pt: 'Agora dá para seguir uma visualização salva, como no Linear: abra o menu de visualizações e clique no sino ao lado, ou aperte Cmd+K com a visualização aberta. Quando um issue entra na visualização, porque alguém o cria ou o altera e ele passa a cumprir os filtros, chega um aviso na Inbox do Track dizendo qual visualização. Funciona com as visualizações de um time e com as das listas Issues, My issues e de um project, inclusive as compartilhadas. Só avisa de issues que você pode ver, nunca das suas próprias mudanças, e um issue que já espera não lido na sua Inbox não avisa duas vezes. Se você recebe os avisos do Track por email, na hora ou no resumo diário, estes também chegam assim.',
    },
  ],
} satisfies ChangelogEntry;
