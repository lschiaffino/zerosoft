import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-22-1126-lines-inbox-slash-not-draft',
  date: '2026-12-22',
  title: {
    en: 'Lines and Inbox: opening the "/" menu no longer leaves "Draft: /" on the chat',
    es: 'Lines e Inbox: abrir el menú "/" ya no deja "Borrador: /" en el chat',
    pt: 'Lines e Inbox: abrir o menu "/" não deixa mais "Rascunho: /" na conversa',
  },
  items: [
    {
      product: 'groups',
      en: 'A lone "/" or a half-typed command in the message field is the command menu, not a message: the chat row no longer shows it as a draft, and it does not appear under Drafts.',
      es: 'Una "/" sola o un comando a medio escribir en el campo del mensaje es el menú de comandos, no un mensaje: la fila del chat ya no lo muestra como borrador y no aparece en Borradores.',
      pt: 'Uma "/" sozinha ou um comando digitado pela metade no campo da mensagem é o menu de comandos, não uma mensagem: a linha da conversa não mostra mais isso como rascunho e não aparece em Rascunhos.',
    },
    {
      product: 'inbox',
      en: 'Typing "/" in a WhatsApp chat no longer shows "Draft: /" in the list or saves it as a draft. Text you actually write still shows as a draft right away.',
      es: 'Escribir "/" en un chat de WhatsApp ya no muestra "Borrador: /" en la lista ni lo guarda como borrador. Lo que escribís de verdad sigue apareciendo como borrador al instante.',
      pt: 'Digitar "/" em uma conversa do WhatsApp não mostra mais "Rascunho: /" na lista nem salva isso como rascunho. O que você escreve de verdade continua aparecendo como rascunho na hora.',
    },
  ],
} satisfies ChangelogEntry;
