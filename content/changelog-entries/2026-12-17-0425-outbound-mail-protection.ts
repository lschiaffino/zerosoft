import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-17-0425-outbound-mail-protection',
  date: '2026-12-17',
  title: {
    en: 'More protection against misuse of outgoing email',
    es: 'Más protección contra el mal uso del email de salida',
    pt: 'Mais proteção contra o mau uso do e-mail de saída',
  },
  items: [
    {
      product: 'sign',
      en: 'Email that a workspace sends to people outside it now has a daily limit, lower in a new workspace\'s first days, and reminders count toward it. Bulk send opens after those first days. If you hit the limit, Sign tells you before anything goes out.',
      es: 'Los emails que un workspace manda a personas de afuera ahora tienen un límite por día, más bajo los primeros días de un workspace nuevo, y los recordatorios cuentan. El envío masivo se habilita pasados esos días. Si llegás al límite, Sign te avisa antes de que salga algo.',
      pt: 'Os e-mails que um workspace envia para pessoas de fora agora têm um limite por dia, menor nos primeiros dias de um workspace novo, e os lembretes contam. O envio em massa é liberado depois desses dias. Se você chegar ao limite, o Sign avisa antes de qualquer coisa sair.',
    },
  ],
} satisfies ChangelogEntry;
