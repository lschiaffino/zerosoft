import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-2230-assistant-chat-bulk',
  date: '2026-12-31',
  title: {
    en: 'Assistant: act on many chats at once, see a chat\'s details and your activity per day',
    es: 'Asistente: actuá sobre muchos chats a la vez, mirá el detalle de un chat y tu actividad por día',
    pt: 'Assistente: aja em muitas conversas de uma vez, veja os detalhes de uma conversa e sua atividade por dia',
  },
  items: [
    {
      product: 'inbox',
      en: 'Ask "archive everything older than 30 days" or "mark all groups as read" and the assistant prepares one card with how many chats it will change and some names. It can archive, unarchive, mark read or unread, pin, favorite, snooze or move to a folder up to 500 chats, and nothing changes until you confirm. It can also tell you the state of a chat (folders, number, reminder, draft) and how many messages you got and sent each day, without reading any message.',
      es: 'Pedile "archivá todo lo de hace más de 30 días" o "marcá todos los grupos como leídos" y el asistente arma una sola tarjeta con cuántos chats cambia y algunos nombres. Puede archivar, desarchivar, marcar como leídos o no leídos, fijar, sumar a favoritos, posponer o mover a una carpeta hasta 500 chats, y nada cambia hasta que confirmás. También te dice el estado de un chat (carpetas, número, recordatorio, borrador) y cuántos mensajes recibiste y mandaste cada día, sin leer ningún mensaje.',
      pt: 'Peça "arquive tudo com mais de 30 dias" ou "marque todos os grupos como lidos" e o assistente prepara um só cartão com quantas conversas vai mudar e alguns nomes. Ele pode arquivar, desarquivar, marcar como lidas ou não lidas, fixar, favoritar, adiar ou mover para uma pasta até 500 conversas, e nada muda até você confirmar. Também mostra o estado de uma conversa (pastas, número, lembrete, rascunho) e quantas mensagens você recebeu e enviou por dia, sem ler nenhuma mensagem.',
    },
    {
      product: 'groups',
      en: 'The same in Lines, only with the chats you can see: archive, close, reopen, mark read, pin, mute or flag many chats at once; a chat\'s line, assignee, labels and status; and messages per day.',
      es: 'Lo mismo en Lines, solo con los chats que podés ver: archivar, cerrar, reabrir, marcar como leídos, fijar, silenciar o marcar muchos chats a la vez; la línea, la persona asignada, las etiquetas y el estado de un chat; y los mensajes por día.',
      pt: 'O mesmo no Lines, só com as conversas que você pode ver: arquivar, fechar, reabrir, marcar como lidas, fixar, silenciar ou marcar muitas conversas de uma vez; a linha, o responsável, as etiquetas e o estado de uma conversa; e as mensagens por dia.',
    },
  ],
} satisfies ChangelogEntry;
