import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-27-1136-chat-lock',
  date: '2026-12-27',
  title: {
    en: 'Lines and Inbox: lock a chat behind your PIN',
    es: 'Lines e Inbox: bloqueá un chat con tu PIN',
    pt: 'Lines e Inbox: tranque uma conversa com o seu PIN',
  },
  items: [
    {
      product: 'groups',
      en: 'Like Chat lock in WhatsApp: Lock chat, in the menu of a chat in the list, takes it out of your list, search and counters and puts it in Locked chats, at the top of the list. The first time you set a PIN of 4 to 12 digits; after that, Locked chats and a locked chat opened by its link ask for it. Notifications of a locked chat show neither who wrote nor what. The lock is only yours: teammates still see a shared chat as usual.',
      es: 'Como Bloquear chat de WhatsApp: Bloquear chat, en el menú de un chat de la lista, lo saca de tu lista, de la búsqueda y de los contadores y lo pone en Chats bloqueados, arriba de la lista. La primera vez ponés un PIN de 4 a 12 dígitos; después, Chats bloqueados y un chat bloqueado abierto por su link lo piden. Los avisos de un chat bloqueado no dicen quién escribió ni qué. El bloqueo es solo tuyo: el equipo sigue viendo un chat compartido como siempre.',
      pt: 'Como Trancar conversa do WhatsApp: Trancar conversa, no menu de uma conversa da lista, tira ela da sua lista, da busca e dos contadores e coloca em Conversas trancadas, no topo da lista. Na primeira vez você define um PIN de 4 a 12 dígitos; depois, Conversas trancadas e uma conversa trancada aberta pelo link pedem o PIN. Os avisos de uma conversa trancada não mostram quem escreveu nem o quê. A trava é só sua: a equipe continua vendo uma conversa compartilhada como sempre.',
    },
    {
      product: 'inbox',
      en: 'The same for your WhatsApp chats in Inbox, from the chat menu or from More on the phone, with the same PIN as in Lines. Forgot PIN unlocks every chat and deletes the PIN, without deleting any message.',
      es: 'Lo mismo para tus chats de WhatsApp en Inbox, desde el menú del chat o desde Más en el teléfono, con el mismo PIN que en Lines. Olvidé el PIN desbloquea todos los chats y borra el PIN, sin borrar ningún mensaje.',
      pt: 'O mesmo para as suas conversas do WhatsApp no Inbox, pelo menu da conversa ou por Mais no celular, com o mesmo PIN do Lines. Esqueci o PIN destranca todas as conversas e apaga o PIN, sem apagar nenhuma mensagem.',
    },
  ],
} satisfies ChangelogEntry;
