import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-20-0215-wa-message-cue',
  date: '2026-12-20',
  title: {
    en: 'Lines and Inbox: the unread count on the tab and a sound when a message arrives',
    es: 'Lines e Inbox: la cuenta de no leídos en la pestaña y un sonido cuando llega un mensaje',
    pt: 'Lines e Inbox: a contagem de não lidas na aba e um som quando chega uma mensagem',
  },
  items: [
    {
      product: 'groups',
      en: 'With Lines in a background tab you now notice a new message like in WhatsApp Web: the tab icon carries the count of unread chats, next to the count the title already had, and a short tone plays when a message arrives in a chat that is not muted. With that chat open in front of you it stays quiet. Turn the tone off for this browser in Settings › Apps.',
      es: 'Con Lines en una pestaña de fondo ahora te enterás de un mensaje nuevo como en WhatsApp Web: el ícono de la pestaña lleva la cuenta de chats sin leer, además de la cuenta que ya tenía el título, y suena un tono corto cuando llega un mensaje a un chat que no está silenciado. Con ese chat abierto y a la vista no suena. El tono se apaga para este navegador en Ajustes › Apps.',
      pt: 'Com o Lines em uma aba em segundo plano agora você percebe uma mensagem nova como no WhatsApp Web: o ícone da aba leva a contagem de conversas não lidas, além da contagem que o título já tinha, e toca um tom curto quando chega uma mensagem em uma conversa que não está silenciada. Com essa conversa aberta e à vista não toca. O tom se desliga para este navegador em Ajustes › Apps.',
    },
    {
      product: 'inbox',
      en: 'The Inbox tab now shows how many conversations are unread, in the title and on the icon, so you see it from another tab. A short tone plays when a WhatsApp message arrives in a chat that is not muted; email stays silent. Turn the tone off for this browser in Settings › Notifications.',
      es: 'La pestaña de Inbox ahora muestra cuántas conversaciones tenés sin leer, en el título y sobre el ícono, así lo ves desde otra pestaña. Suena un tono corto cuando llega un WhatsApp a un chat que no está silenciado; el correo no suena. El tono se apaga para este navegador en Ajustes › Notificaciones.',
      pt: 'A aba do Inbox agora mostra quantas conversas estão não lidas, no título e sobre o ícone, assim você vê de outra aba. Toca um tom curto quando chega um WhatsApp em uma conversa que não está silenciada; o e-mail não toca. O tom se desliga para este navegador em Ajustes › Notificações.',
    },
  ],
} satisfies ChangelogEntry;
