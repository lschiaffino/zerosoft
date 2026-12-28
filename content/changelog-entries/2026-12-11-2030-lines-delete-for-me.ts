import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-11-2030-lines-delete-for-me',
  date: '2026-12-11',
  title: {
    en: 'Lines: delete a message for you only',
    es: 'Lines: borrar un mensaje solo para vos',
    pt: 'Lines: apagar uma mensagem só para você',
  },
  items: [
    {
      product: 'groups',
      en: 'The message menu now has Delete for me, like WhatsApp and Inbox. The message leaves the chat and its search for you; the rest of the team still sees it and nothing changes on WhatsApp. It sits above Delete for everyone in both apps.',
      es: 'El menú de un mensaje ahora tiene Borrar para mí, como WhatsApp e Inbox. El mensaje sale del chat y de su búsqueda para vos; el resto del equipo lo sigue viendo y en WhatsApp no cambia nada. En las dos apps va arriba de Borrar para todos.',
      pt: 'O menu da mensagem agora tem Apagar para mim, como no WhatsApp e no Inbox. A mensagem sai da conversa e da pesquisa para você; o resto da equipe continua vendo e nada muda no WhatsApp. Nas duas apps fica acima de Apagar para todos.',
    },
  ],
} satisfies ChangelogEntry;
