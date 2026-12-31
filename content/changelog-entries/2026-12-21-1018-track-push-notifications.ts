import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-21-1018-track-push-notifications',
  date: '2026-12-21',
  title: {
    en: 'Track: push notifications on your computer and phone',
    es: 'Track: avisos push en la computadora y el teléfono',
    pt: 'Track: notificações push no computador e no celular',
  },
  items: [
    {
      product: 'track',
      en: 'As in Linear, Track settings › Notifications has push notifications: turn them on, allow them in the browser and pick what you want to hear about (issues assigned to you, mentions, comments, status changes, and reminders, which include due date notices and SLA alerts). They reach every browser where you turned them on, and the app added to your phone home screen. Each one says what happened and opens the issue. At most five go out per minute, the most important first; anything you already read in Track is not sent.',
      es: 'Como en Linear, Ajustes de Track › Avisos tiene avisos push: los prendés, los permitís en el navegador y elegís de qué querés enterarte (issues que te asignan, menciones, comentarios, cambios de estado y recordatorios, que incluyen los avisos de vencimiento y los de SLA). Llegan a cada navegador donde los prendiste y a la app agregada a la pantalla de inicio del teléfono. Cada uno dice qué pasó y abre el issue. Salen como mucho cinco por minuto, primero lo más importante; lo que ya leíste en Track no se manda.',
      pt: 'Como no Linear, Configurações do Track › Notificações tem notificações push: você ativa, permite no navegador e escolhe sobre o que quer saber (issues atribuídos a você, menções, comentários, mudanças de status e lembretes, que incluem os avisos de vencimento e os de SLA). Chegam em cada navegador onde você ativou e no app adicionado à tela de início do celular. Cada uma diz o que aconteceu e abre o issue. Saem no máximo cinco por minuto, primeiro o mais importante; o que você já leu no Track não é enviado.',
    },
  ],
} satisfies ChangelogEntry;
