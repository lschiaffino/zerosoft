import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-11-0420-day-chip-over-time',
  date: '2026-12-11',
  title: {
    en: 'The date at the top of a chat no longer sits on a message time',
    es: 'La fecha de arriba de un chat ya no queda encima de la hora de un mensaje',
    pt: 'A data no topo de uma conversa não fica mais em cima do horário de uma mensagem',
  },
  items: [
    {
      product: 'groups',
      en: 'When you scroll a chat, the date that stays at the top ("Today", "Yesterday" or a day) fades out while a message time passes under it, and when you stop. On the phone it used to cover the time of messages in the middle of the screen. Same in every look, light and dark.',
      es: 'Al desplazar un chat, la fecha que queda arriba ("Hoy", "Ayer" o un día) se esconde mientras pasa la hora de un mensaje por debajo, y cuando parás. En el teléfono tapaba la hora de los mensajes del medio de la pantalla. Igual en todos los aspectos, claro y oscuro.',
      pt: 'Ao rolar uma conversa, a data que fica no topo ("Hoje", "Ontem" ou um dia) some enquanto o horário de uma mensagem passa por baixo, e quando você para. No celular ela cobria o horário das mensagens do meio da tela. Igual em todos os aspectos, claro e escuro.',
    },
    {
      product: 'inbox',
      en: 'The same fix in WhatsApp chats in Inbox.',
      es: 'El mismo arreglo en los chats de WhatsApp de Inbox.',
      pt: 'A mesma correção nas conversas do WhatsApp no Inbox.',
    },
  ],
} satisfies ChangelogEntry;
