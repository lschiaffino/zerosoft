import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-13-0652-inbox-unsubscribe',
  date: '2026-12-13',
  title: {
    en: 'Inbox: unsubscribe from a newsletter in one click',
    es: 'Inbox: darse de baja de un boletín en un clic',
    pt: 'Inbox: cancelar a inscrição em uma newsletter com um clique',
  },
  items: [
    {
      product: 'inbox',
      en: 'An email from a mailing list (Gmail or Outlook) shows Unsubscribe next to the sender, like Gmail. After you confirm, Inbox asks the sender to stop with the one-click unsubscribe when the list offers it, or sends the unsubscribe email from your account; if the list only has a page, it opens in a new tab. The thread is marked done (with Undo) and the email shows that you unsubscribed. Also from / and Cmd+K.',
      es: 'Un correo de una lista (Gmail u Outlook) muestra Darse de baja al lado de quien lo manda, como Gmail. Al confirmar, Inbox le pide la baja a quien lo manda en un clic cuando la lista lo permite, o manda el correo de baja desde tu cuenta; si la lista solo tiene una página, se abre en otra pestaña. El hilo queda en Hecho (con Deshacer) y el correo muestra que pediste la baja. También desde / y Cmd+K.',
      pt: 'Um e-mail de uma lista (Gmail ou Outlook) mostra Cancelar inscrição ao lado de quem enviou, como o Gmail. Ao confirmar, o Inbox pede o cancelamento a quem enviou com um clique quando a lista permite, ou manda o e-mail de cancelamento da sua conta; se a lista só tem uma página, ela abre em outra aba. A conversa fica em Feito (com Desfazer) e o e-mail mostra que você cancelou. Também pelo / e pelo Cmd+K.',
    },
  ],
} satisfies ChangelogEntry;
