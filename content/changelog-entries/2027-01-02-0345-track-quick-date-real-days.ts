import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-02-0345-track-quick-date-real-days',
  date: '2027-01-02',
  title: {
    en: 'Track: a date typed in the issue title has to exist',
    es: 'Track: la fecha que escribís en el título de un issue tiene que existir',
    pt: 'Track: a data digitada no título de um issue precisa existir',
  },
  items: [
    {
      product: 'track',
      en: 'When you create an issue, typing @2026-02-30 or @2026-13-01 in the title used to save that impossible day as the due date, and the list showed it as a different day (March 2). Now only real days set the due date; anything else stays in the title as you typed it, so you can spot it and fix it. @today, @tomorrow and real dates like @2028-02-29 work as before.',
      es: 'Al crear un issue, escribir @2026-02-30 o @2026-13-01 en el título guardaba ese día imposible como vencimiento, y la lista lo mostraba como otro día (2 de marzo). Ahora solo un día que existe pone el vencimiento; lo demás queda en el título tal como lo escribiste, así lo ves y lo corregís. @hoy, @mañana y fechas reales como @2028-02-29 andan como antes.',
      pt: 'Ao criar um issue, digitar @2026-02-30 ou @2026-13-01 no título salvava esse dia impossível como vencimento, e a lista mostrava outro dia (2 de março). Agora só um dia que existe define o vencimento; o resto fica no título do jeito que você digitou, para você ver e corrigir. @hoje, @amanhã e datas reais como @2028-02-29 funcionam como antes.',
    },
  ],
} satisfies ChangelogEntry;
