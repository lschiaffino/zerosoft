import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-05-1250-inbox-agenda',
  date: '2026-12-05',
  title: {
    en: 'Inbox: your agenda next to your inbox',
    es: 'Inbox: tu agenda al lado de la bandeja',
    pt: 'Inbox: sua agenda ao lado da caixa',
  },
  items: [
    {
      product: 'inbox',
      en: 'The Agenda button next to the search shows the meetings of your day: the Google Calendar or Outlook you connected in Cal and the Cal bookings you host. Move to the next or previous day, join a video call with one click and open the day in Cal. With nothing open, the same agenda sits in the right pane. Only you see yours.',
      es: 'El botón Agenda al lado de la búsqueda muestra las reuniones de tu día: el Google Calendar o el Outlook que conectaste en Cal y las reservas de Cal que atendés. Pasá al día siguiente o al anterior, entrá a una videollamada con un clic y abrí el día en Cal. Sin nada abierto, la misma agenda está en el panel de la derecha. Solo vos ves la tuya.',
      pt: 'O botão Agenda ao lado da busca mostra as reuniões do seu dia: o Google Agenda ou o Outlook que você conectou no Cal e as reservas do Cal que você atende. Passe para o dia seguinte ou anterior, entre numa videochamada com um clique e abra o dia no Cal. Sem nada aberto, a mesma agenda fica no painel da direita. Só você vê a sua.',
    },
    {
      product: 'inbox',
      en: 'Without a calendar connected, the agenda offers to connect Google Calendar from there. All-day events do not show yet.',
      es: 'Sin calendario conectado, la agenda ofrece conectar Google Calendar desde ahí. Los eventos de todo el día todavía no se ven.',
      pt: 'Sem agenda conectada, ela oferece conectar o Google Agenda dali mesmo. Os eventos de dia inteiro ainda não aparecem.',
    },
  ],
} satisfies ChangelogEntry;
