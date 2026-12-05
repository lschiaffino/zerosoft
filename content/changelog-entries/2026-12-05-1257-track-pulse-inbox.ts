import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-05-1257-track-pulse-inbox',
  date: '2026-12-05',
  title: {
    en: 'Track: the updates summary in your Inbox',
    es: 'Track: el resumen de updates en tu Inbox',
    pt: 'Track: o resumo de updates na sua Inbox',
  },
  items: [
    {
      product: 'track',
      en: 'The summary of new updates on what you follow now also arrives as an item in the Track Inbox, every morning or on Monday mornings. It says how many updates there are and from which projects and initiatives, and opens Track › Updates. In Settings › Notifications you choose where it arrives: the Inbox, email or both. Unsubscribing from the email only turns off the email.',
      es: 'El resumen de updates nuevos de lo que seguís ahora también llega como un aviso en el Inbox de Track, cada mañana o los lunes. Dice cuántos updates hay y de qué proyectos e iniciativas, y abre Track › Updates. En Ajustes › Avisos elegís dónde llega: el Inbox, el email o los dos. Darte de baja del email apaga solo el email.',
      pt: 'O resumo de updates novos do que você segue agora também chega como um aviso na Inbox do Track, toda manhã ou às segundas. Diz quantos updates há e de quais projetos e iniciativas, e abre Track › Updates. Em Ajustes › Avisos você escolhe onde chega: a Inbox, o e-mail ou os dois. Cancelar o e-mail desliga só o e-mail.',
    },
  ],
} satisfies ChangelogEntry;
