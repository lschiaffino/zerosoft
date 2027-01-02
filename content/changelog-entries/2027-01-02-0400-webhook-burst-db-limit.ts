import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-02-0400-webhook-burst-db-limit',
  date: '2027-01-02',
  title: {
    en: 'A burst of WhatsApp ticks no longer takes the app down',
    es: 'Una ráfaga de tildes de WhatsApp ya no tira la app',
    pt: 'Uma rajada de confirmações do WhatsApp não derruba mais o app',
  },
  items: [
    {
      product: 'groups',
      en: 'One line sent about a thousand delivered and read ticks a minute, and handling them all at once used up the database connections: for five minutes the rest of zerosoft showed errors. Now only a few WhatsApp notifications use the database at the same time, the rest wait their turn or are retried by WhatsApp, and a tick we already applied is skipped.',
      es: 'Una línea mandó unas mil tildes de entregado y leído por minuto y, al procesarlas todas a la vez, se agotaron las conexiones a la base: durante cinco minutos el resto de zerosoft dio error. Ahora solo unos pocos avisos de WhatsApp usan la base a la vez, el resto espera su turno o WhatsApp lo reintenta, y una tilde que ya aplicamos se saltea.',
      pt: 'Uma linha enviou cerca de mil confirmações de entregue e lido por minuto e, ao processá-las todas ao mesmo tempo, as conexões com o banco se esgotaram: durante cinco minutos o resto do zerosoft deu erro. Agora só alguns avisos do WhatsApp usam o banco ao mesmo tempo, o resto espera a vez ou o WhatsApp tenta de novo, e uma confirmação já aplicada é pulada.',
    },
    {
      product: 'inbox',
      en: 'The same in Inbox.',
      es: 'Lo mismo en Inbox.',
      pt: 'O mesmo no Inbox.',
    },
  ],
} satisfies ChangelogEntry;
