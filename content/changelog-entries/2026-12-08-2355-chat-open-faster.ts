import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-08-2355-chat-open-faster',
  date: '2026-12-08',
  title: {
    en: 'Inbox and Lines: chats open faster',
    es: 'Inbox y Lines: los chats abren más rápido',
    pt: 'Inbox e Lines: as conversas abrem mais rápido',
  },
  items: [
    {
      product: 'inbox',
      en: 'Opening a chat could take several seconds when your Inbox had a lot of messages. The messages, the pinned bar and the group members were read by going through all of your messages and chats instead of only that chat, and each step waited for the one before. Now each read uses the chat itself and the independent ones run together, so the chat shows up sooner. What you see in the chat is the same.',
      es: 'Abrir un chat podía tardar varios segundos cuando tu Inbox tenía muchos mensajes. Los mensajes, la franja de fijados y los integrantes del grupo se leían recorriendo todos tus mensajes y chats en lugar de solo ese chat, y cada paso esperaba al anterior. Ahora cada lectura va directo al chat y las que no dependen entre sí corren juntas, así que el chat aparece antes. Lo que ves en el chat es lo mismo.',
      pt: 'Abrir uma conversa podia levar vários segundos quando seu Inbox tinha muitas mensagens. As mensagens, a faixa de fixadas e os participantes do grupo eram lidos percorrendo todas as suas mensagens e conversas em vez de só aquela conversa, e cada passo esperava o anterior. Agora cada leitura vai direto à conversa e as que não dependem entre si rodam juntas, então a conversa aparece antes. O que você vê na conversa continua igual.',
    },
    {
      product: 'groups',
      en: 'The same in Lines: the messages of a chat are read from that chat only, not by going through every message of the workspace, and the names, quotes and contact photos that go with them load together.',
      es: 'Lo mismo en Lines: los mensajes de un chat se leen solo de ese chat, sin recorrer todos los mensajes del workspace, y los nombres, las citas y las fotos de contacto que los acompañan cargan juntos.',
      pt: 'O mesmo no Lines: as mensagens de uma conversa são lidas só daquela conversa, sem percorrer todas as mensagens do workspace, e os nomes, as citações e as fotos de contato que as acompanham carregam juntos.',
    },
  ],
} satisfies ChangelogEntry;
