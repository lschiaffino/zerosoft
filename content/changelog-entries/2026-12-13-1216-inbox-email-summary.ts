import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-13-1216-inbox-email-summary',
  date: '2026-12-13',
  title: {
    en: 'Inbox: an email thread in one line',
    es: 'Inbox: un hilo de correo en una línea',
    pt: 'Inbox: uma conversa de e-mail em uma linha',
  },
  items: [
    {
      product: 'inbox',
      en: 'Under the header of an email thread, Summarize writes the thread in one line with AI: what it is about and what is waiting for you. The row in the list shows that line instead of the last email until new emails arrive; then the thread says it is outdated and Update writes it again. Only when you ask for it.',
      es: 'Debajo de la cabecera de un hilo de correo, Resumir escribe el hilo en una línea con IA: de qué trata y qué te espera. La fila de la lista muestra esa línea en lugar del último correo hasta que lleguen correos nuevos; ahí el hilo dice que quedó vieja y Actualizar la vuelve a escribir. Solo cuando lo pedís.',
      pt: 'Embaixo do cabeçalho de uma conversa de e-mail, Resumir escreve a conversa em uma linha com IA: do que se trata e o que está esperando por você. A linha da lista mostra esse resumo no lugar do último e-mail até chegarem e-mails novos; aí a conversa avisa que ficou antigo e Atualizar escreve de novo. Só quando você pede.',
    },
  ],
} satisfies ChangelogEntry;
