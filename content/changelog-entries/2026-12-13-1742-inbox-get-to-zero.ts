import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-13-1742-inbox-get-to-zero',
  date: '2026-12-13',
  title: {
    en: 'Inbox: get to zero by archiving older chats at once',
    es: 'Inbox: llegar a cero archivando lo viejo de una vez',
    pt: 'Inbox: zerar a caixa arquivando o antigo de uma vez',
  },
  items: [
    {
      product: 'inbox',
      en: 'The new button next to the search archives, in one step, every chat of the open view or folder with no activity in the last day, week or month (or all of them). Before confirming it says how many chats it will archive. Pinned chats stay, emails also leave the Gmail or Outlook inbox, as with E, and Undo in the notice brings them all back.',
      es: 'El botón nuevo al lado de la búsqueda archiva de una vez todos los chats de la vista o carpeta abierta sin movimiento en el último día, semana o mes (o todos). Antes de confirmar dice cuántos chats va a archivar. Los fijados quedan, los correos salen también de la bandeja de Gmail u Outlook, como con E, y Deshacer en el aviso los trae a todos de vuelta.',
      pt: 'O botão novo ao lado da busca arquiva de uma vez todas as conversas da visão ou pasta aberta sem movimento no último dia, semana ou mês (ou todas). Antes de confirmar, diz quantas conversas vai arquivar. As fixadas ficam, os e-mails também saem da caixa do Gmail ou do Outlook, como com E, e Desfazer no aviso traz todas de volta.',
    },
  ],
} satisfies ChangelogEntry;
