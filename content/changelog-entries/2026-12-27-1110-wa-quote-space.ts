import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-27-1110-wa-quote-space',
  date: '2026-12-27',
  title: {
    en: 'Lines and Inbox: ">50" is no longer shown as a quote',
    es: 'Lines e Inbox: ">50" ya no se muestra como cita',
    pt: 'Lines e Inbox: ">50" não aparece mais como citação',
  },
  items: [
    {
      product: 'groups',
      en: 'A line that started with ">" right before a number or a sign, like ">50 people" or ">=18", was shown as a quote and lost its ">". As on WhatsApp, a quote now needs "> " with a space. The quote button in the composer also adds a quote to such a line instead of removing its ">".',
      es: 'Un renglón que empezaba con ">" pegado a un número o un signo, como ">50 personas" o ">=18", se mostraba como cita y perdía el ">". Como en WhatsApp, ahora una cita necesita "> " con un espacio. El botón de cita de la caja de escribir también le agrega la cita a ese renglón en vez de sacarle el ">".',
      pt: 'Uma linha que começava com ">" colado a um número ou sinal, como ">50 pessoas" ou ">=18", aparecia como citação e perdia o ">". Como no WhatsApp, agora uma citação precisa de "> " com espaço. O botão de citação da caixa de escrever também adiciona a citação a essa linha em vez de tirar o ">".',
    },
    {
      product: 'inbox',
      en: 'In WhatsApp chats, a line like ">50 people" keeps its ">" and is no longer shown as a quote. A quote needs "> " with a space, as on WhatsApp.',
      es: 'En los chats de WhatsApp, un renglón como ">50 personas" conserva su ">" y ya no se muestra como cita. Una cita necesita "> " con un espacio, como en WhatsApp.',
      pt: 'Nas conversas do WhatsApp, uma linha como ">50 pessoas" mantém o ">" e não aparece mais como citação. Uma citação precisa de "> " com espaço, como no WhatsApp.',
    },
  ],
} satisfies ChangelogEntry;
