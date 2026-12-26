import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-16-0515-inbox-ask-ai-search',
  date: '2026-12-16',
  title: {
    en: 'Inbox: ask the assistant about your email and chats',
    es: 'Inbox: preguntale al asistente por tus correos y chats',
    pt: 'Inbox: pergunte ao assistente sobre seus e-mails e conversas',
  },
  items: [
    {
      product: 'inbox',
      en: 'Ask the assistant (⌘J) things like when your flight is or what someone sent about a contract. It searches the text of every email and message in your Inbox with the same filters as the search field (from:, to:, subject:, has:attachment, is:unread, after: and more) and answers with a link that opens each message. Like reading your chats, it asks your permission first, and what it found is not saved in the conversation.',
      es: 'Preguntale al asistente (⌘J) cosas como cuándo es tu vuelo o qué mandó alguien sobre un contrato. Busca en el texto de todos los correos y mensajes de tu Inbox con los mismos filtros del campo de búsqueda (from:, to:, subject:, has:attachment, is:unread, after: y más) y contesta con un link que abre cada mensaje. Como al leer tus chats, primero pide tu permiso, y lo que encontró no queda guardado en la charla.',
      pt: 'Pergunte ao assistente (⌘J) coisas como quando é o seu voo ou o que alguém mandou sobre um contrato. Ele busca no texto de todos os e-mails e mensagens do seu Inbox com os mesmos filtros do campo de busca (from:, to:, subject:, has:attachment, is:unread, after: e mais) e responde com um link que abre cada mensagem. Como ao ler suas conversas, primeiro pede sua permissão, e o que encontrou não fica salvo na conversa.',
    },
  ],
} satisfies ChangelogEntry;
