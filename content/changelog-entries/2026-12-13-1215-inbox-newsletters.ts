import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-13-1215-inbox-newsletters',
  date: '2026-12-13',
  title: {
    en: 'Inbox: Newsletters, your subscriptions, and blocking a sender that keeps writing',
    es: 'Inbox: Boletines, tus suscripciones y bloquear a quien sigue escribiendo',
    pt: 'Inbox: Newsletters, suas inscrições e bloquear quem continua escrevendo',
  },
  items: [
    {
      product: 'inbox',
      en: 'With an email account, the new Newsletters tab gathers the emails from mailing lists, and To reply leaves them out. Manage subscriptions lists who sends them, how many and the latest, with Unsubscribe right there. If a sender keeps writing after you unsubscribed, the list says so and its new email offers Block: its threads go to Archived (also in Gmail or Outlook) and what it sends later arrives already archived. Unblock from the same list.',
      es: 'Con una cuenta de correo, la pestaña nueva Boletines junta los correos de listas, y Por responder los deja afuera. Administrar suscripciones lista quién los manda, cuántos y el último, con Darse de baja ahí mismo. Si alguien sigue escribiendo después de la baja, la lista lo dice y su correo nuevo ofrece Bloquear: sus hilos van a Archivados (también en Gmail u Outlook) y lo que mande después llega ya archivado. Se desbloquea desde la misma lista.',
      pt: 'Com uma conta de e-mail, a nova aba Newsletters junta os e-mails de listas, e Para responder deixa eles de fora. Gerenciar inscrições lista quem envia, quantos e o último, com Cancelar inscrição ali mesmo. Se alguém continua escrevendo depois do cancelamento, a lista avisa e o e-mail novo oferece Bloquear: as conversas vão para Arquivados (também no Gmail ou no Outlook) e o que mandar depois já chega arquivado. Desbloqueie pela mesma lista.',
    },
  ],
} satisfies ChangelogEntry;
