import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-1833-wa-archive-health',
  date: '2026-12-28',
  title: {
    en: 'Inbox and Lines: archiving problems with WhatsApp are found on their own',
    es: 'Inbox y Lines: los problemas del archivado con WhatsApp se detectan solos',
    pt: 'Inbox e Lines: os problemas do arquivamento com o WhatsApp são detectados sozinhos',
  },
  items: [
    {
      product: 'inbox',
      en: 'Every hour the app checks whether each WhatsApp number can still read and send archive changes, without sending anything to WhatsApp. If the number lost what it needs to sync archiving, or archives from here keep failing, the notice above the chat list says so and asks you to link it again. Before, archiving could stop syncing without any notice.',
      es: 'Cada hora la app revisa si cada número de WhatsApp todavía puede leer y mandar cambios de archivado, sin mandar nada a WhatsApp. Si el número perdió lo que necesita para sincronizar el archivado, o los archivados de acá siguen fallando, el aviso arriba de la lista de chats lo dice y te pide volver a vincularlo. Antes el archivado podía dejar de sincronizarse sin ningún aviso.',
      pt: 'A cada hora o app verifica se cada número de WhatsApp ainda consegue ler e enviar mudanças de arquivamento, sem mandar nada ao WhatsApp. Se o número perdeu o que precisa para sincronizar o arquivamento, ou os arquivamentos daqui continuam falhando, o aviso acima da lista de chats diz isso e pede para vincular de novo. Antes o arquivamento podia parar de sincronizar sem nenhum aviso.',
    },
    {
      product: 'groups',
      en: 'The same check runs for every line in Lines.',
      es: 'La misma revisión corre para cada línea de Lines.',
      pt: 'A mesma verificação roda para cada linha do Lines.',
    },
  ],
} satisfies ChangelogEntry;
