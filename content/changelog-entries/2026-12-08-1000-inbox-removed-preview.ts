import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-08-1000-inbox-removed-preview',
  date: '2026-12-08',
  title: {
    en: 'Inbox: Removed from Inbox shows what each chat was about',
    es: 'Inbox: Sacados de Inbox muestra de qué era cada chat',
    pt: 'Inbox: Removidos do Inbox mostra do que era cada conversa',
  },
  items: [
    {
      product: 'inbox',
      en: 'In Archived › Removed from Inbox, each chat now shows its last message under the name, and an email shows its subject, like the main list. Before, only the name showed, so several emails from the same person looked the same and were hard to find.',
      es: 'En Archivados › Sacados de Inbox, cada chat ahora muestra su último mensaje debajo del nombre, y un correo muestra su asunto, como en la lista. Antes se veía solo el nombre, así que varios correos de la misma persona se veían iguales y costaba encontrarlos.',
      pt: 'Em Arquivadas › Removidos do Inbox, cada conversa agora mostra a última mensagem abaixo do nome, e um e-mail mostra o assunto, como na lista. Antes aparecia só o nome, então vários e-mails da mesma pessoa pareciam iguais e eram difíceis de achar.',
    },
  ],
} satisfies ChangelogEntry;
