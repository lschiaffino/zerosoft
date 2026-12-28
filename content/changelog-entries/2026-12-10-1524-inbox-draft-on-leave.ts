import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-10-1524-inbox-draft-on-leave',
  date: '2026-12-10',
  title: {
    en: 'Inbox: drafts are kept when you leave the page',
    es: 'Inbox: el borrador queda al irte de la página',
    pt: 'Inbox: o rascunho fica salvo ao sair da página',
  },
  items: [
    {
      product: 'inbox',
      en: 'If you went to another page right after typing, or while an email was waiting to go out with Undo send, the draft sometimes did not reach the server and the field was empty when you came back. It is now saved every time.',
      es: 'Si te ibas a otra página justo después de escribir, o mientras un correo esperaba para salir con Deshacer envío, a veces el borrador no llegaba al servidor y al volver el campo estaba vacío. Ahora se guarda siempre.',
      pt: 'Se você ia para outra página logo depois de escrever, ou enquanto um e-mail esperava para sair com Desfazer envio, às vezes o rascunho não chegava ao servidor e o campo estava vazio ao voltar. Agora ele é salvo sempre.',
    },
  ],
} satisfies ChangelogEntry;
