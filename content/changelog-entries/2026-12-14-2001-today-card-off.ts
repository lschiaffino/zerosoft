import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-14-2001-today-card-off',
  date: '2026-12-14',
  title: {
    en: 'Lines and Inbox: the Today card is off by default',
    es: 'Lines e Inbox: la tarjeta Hoy arranca apagada',
    pt: 'Lines e Inbox: o cartão Hoje vem desligado',
  },
  items: [
    {
      product: 'groups',
      en: 'The Today card at the top of the Lines and Inbox lists no longer shows unless you turn it on, in Settings › Notifications › Daily brief › Advanced. While it is off, neither app builds it. The morning email is a separate setting and stays as you left it.',
      es: 'La tarjeta Hoy arriba de las listas de Lines e Inbox ya no aparece salvo que la prendas, en Ajustes › Avisos › Resumen del día › Avanzado. Mientras está apagada, ninguna de las dos apps la arma. El email de la mañana es otro ajuste y queda como lo dejaste.',
      pt: 'O cartão Hoje no topo das listas do Lines e do Inbox não aparece mais a menos que você ligue, em Ajustes › Avisos › Resumo do dia › Avançado. Enquanto está desligado, nenhum dos dois apps monta o cartão. O e-mail da manhã é outro ajuste e fica como você deixou.',
    },
  ],
} satisfies ChangelogEntry;
