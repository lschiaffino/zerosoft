import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-17-0435-report-abuse',
  date: '2026-12-17',
  title: {
    en: 'Report abuse from Sign and Send emails',
    es: 'Reportar abuso desde los emails de Sign y Send',
    pt: 'Denunciar abuso pelos e-mails do Sign e do Send',
  },
  items: [
    {
      product: 'sign',
      en: 'Emails from Sign and Send to people outside the workspace now have a Report abuse link at the bottom. Anyone who gets an email they did not expect can report it without an account.',
      es: 'Los emails de Sign y Send a personas de afuera del workspace ahora tienen un link Reportar abuso al pie. Quien recibe un email que no esperaba lo puede reportar sin tener cuenta.',
      pt: 'Os e-mails do Sign e do Send para pessoas de fora do workspace agora têm um link Denunciar abuso no rodapé. Quem recebe um e-mail que não esperava pode denunciá-lo sem ter conta.',
    },
  ],
} satisfies ChangelogEntry;
