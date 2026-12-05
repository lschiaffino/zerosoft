import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-05-1908-inbox-agenda-invite-polish',
  date: '2026-12-05',
  title: {
    en: 'Inbox: the agenda and invitation cards read more cleanly',
    es: 'Inbox: la agenda y la tarjeta de invitación se leen mejor',
    pt: 'Inbox: a agenda e o cartão de convite ficam mais fáceis de ler',
  },
  items: [
    {
      product: 'inbox',
      en: 'Times in the agenda and on invitation cards no longer start with a zero ("3:45 PM"). In the agenda the time goes above the event name, so "1 guest" no longer splits across two lines, and the agenda panel stays inside the chat list instead of covering the sidebar.',
      es: 'Las horas de la agenda y de la tarjeta de invitación ya no empiezan con cero ("15:45" o "3:45 PM"). En la agenda el horario va arriba del nombre del evento, así "1 invitado" ya no se parte en dos renglones, y el panel de la agenda queda dentro de la lista de chats en vez de tapar la barra lateral.',
      pt: 'Os horários da agenda e do cartão de convite não começam mais com zero ("15:45" ou "3:45 PM"). Na agenda o horário fica acima do nome do evento, então "1 convidado" não se divide mais em duas linhas, e o painel da agenda fica dentro da lista de chats em vez de cobrir a barra lateral.',
    },
    {
      product: 'inbox',
      en: 'On an invitation card, Yes, Maybe and No look like buttons before you answer, and on a phone the time range stays on one line.',
      es: 'En la tarjeta de una invitación, Sí, Quizás y No se ven como botones antes de responder, y en el teléfono el horario queda entero en un renglón.',
      pt: 'No cartão de um convite, Sim, Talvez e Não aparecem como botões antes de responder, e no celular o horário fica inteiro em uma linha.',
    },
  ],
} satisfies ChangelogEntry;
