import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-28-broadcast-mention-all',
  date: '2026-11-28',
  title: {
    en: 'Lines: @all in sends to many groups',
    es: 'Lines: @todos en los envíos a varios grupos',
    pt: 'Lines: @todos nos envios para vários grupos',
  },
  items: [
    {
      product: 'groups',
      en: 'When you send to many chats at once, now or repeating, "Mention everyone in each group" writes @all and every member of each group gets notified. In one-on-one chats of the same send the word is left out.',
      es: 'Cuando mandás a varios chats a la vez, en el momento o repetido, "Mencionar a todos en cada grupo" escribe @todos y les llega el aviso a todos los miembros de cada grupo. En los chats 1:1 del mismo envío la palabra no sale.',
      pt: 'Quando você envia para várias conversas de uma vez, agora ou recorrente, "Mencionar todos em cada grupo" escreve @todos e todos os membros de cada grupo recebem o aviso. Nas conversas individuais do mesmo envio a palavra não sai.',
    },
  ],
} satisfies ChangelogEntry;
