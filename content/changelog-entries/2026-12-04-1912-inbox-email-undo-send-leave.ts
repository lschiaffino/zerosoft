import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-04-1912-inbox-email-undo-send-leave',
  date: '2026-12-04',
  title: {
    en: 'Inbox: an email waiting to go out is kept as a draft if you close the tab',
    es: 'Inbox: un correo que espera para salir queda como borrador si cerrás la pestaña',
    pt: 'Inbox: um e-mail esperando para sair fica como rascunho se você fechar a aba',
  },
  items: [
    {
      product: 'inbox',
      en: 'With Undo send on, closing or leaving the page while an email waits still asks first. If you leave anyway, the email does not go out and its text stays as the thread’s draft, ready to send when you come back.',
      es: 'Con Deshacer envío prendido, cerrar o dejar la página mientras un correo espera sigue pidiendo confirmación. Si te vas igual, el correo no sale y su texto queda como borrador del hilo, listo para mandarlo al volver.',
      pt: 'Com Desfazer envio ligado, fechar ou sair da página enquanto um e-mail espera continua pedindo confirmação. Se você sair mesmo assim, o e-mail não sai e o texto fica como rascunho da conversa, pronto para enviar quando você voltar.',
    },
    {
      product: 'inbox',
      en: 'Esc on the Undo send bar closes it and sends right away, in Inbox and Lines, and the cursor goes back to the field.',
      es: 'Esc en la barra de Deshacer envío la cierra y manda ya, en Inbox y en Lines, y el cursor vuelve al campo.',
      pt: 'Esc na barra de Desfazer envio a fecha e envia na hora, no Inbox e no Lines, e o cursor volta para o campo.',
    },
  ],
} satisfies ChangelogEntry;
