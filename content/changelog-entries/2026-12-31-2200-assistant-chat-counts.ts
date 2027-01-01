import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-2200-assistant-chat-counts',
  date: '2026-12-31',
  title: {
    en: 'Assistant: exact chat counts in Inbox and Lines',
    es: 'Asistente: cuentas exactas de chats en Inbox y Lines',
    pt: 'Assistente: contagens exatas de conversas no Inbox e no Lines',
  },
  items: [
    {
      product: 'inbox',
      en: 'Ask "how many chats are unarchived?" and the assistant counts them with the same list you see: in the inbox, unread, waiting for your reply, snoozed, archived, in no folder or in a folder. It can also list them, page by page, with names and last activity, never the message text.',
      es: 'Preguntale "¿cuántos chats tengo sin archivar?" y el asistente los cuenta con la misma lista que ves: en la bandeja, sin leer, por responder, pospuestos, archivados, sin carpeta o en una carpeta. También te los lista de a páginas, con nombre y última actividad, nunca el texto de los mensajes.',
      pt: 'Pergunte "quantas conversas não estão arquivadas?" e o assistente conta com a mesma lista que você vê: na caixa de entrada, não lidas, esperando sua resposta, adiadas, arquivadas, sem pasta ou numa pasta. Também lista, página por página, com nome e última atividade, nunca o texto das mensagens.',
    },
    {
      product: 'groups',
      en: 'The same in Lines: open, unread, waiting for a reply, yours, unassigned and archived chats, only from the lines you can see.',
      es: 'Lo mismo en Lines: chats abiertos, sin leer, por responder, tuyos, sin asignar y archivados, solo de las líneas que podés ver.',
      pt: 'O mesmo no Lines: conversas abertas, não lidas, esperando resposta, suas, sem responsável e arquivadas, só das linhas que você pode ver.',
    },
  ],
} satisfies ChangelogEntry;
