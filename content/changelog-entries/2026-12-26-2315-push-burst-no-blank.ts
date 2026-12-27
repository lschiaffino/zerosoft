import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-26-2315-push-burst-no-blank',
  date: '2026-12-26',
  title: {
    en: 'Lines and Inbox: no more empty notification when several messages arrive at once',
    es: 'Lines e Inbox: ya no aparece un aviso vacío cuando llegan varios mensajes juntos',
    pt: 'Lines e Inbox: não aparece mais um aviso vazio quando chegam várias mensagens juntas',
  },
  items: [
    {
      product: 'groups',
      en: 'When a few messages came in within seconds, the first browser notification already showed all of them and the next ones showed an empty "Lines" notification. Now those keep the latest notification in place, without a sound.',
      es: 'Cuando entraban varios mensajes en pocos segundos, el primer aviso del navegador ya los mostraba a todos y los siguientes mostraban un aviso "Lines" vacío. Ahora esos dejan el último aviso en su lugar, sin sonar.',
      pt: 'Quando chegavam várias mensagens em poucos segundos, o primeiro aviso do navegador já mostrava todas e os seguintes mostravam um aviso "Lines" vazio. Agora esses mantêm o último aviso no lugar, sem tocar.',
    },
    {
      product: 'inbox',
      en: 'The same for Inbox notifications of new WhatsApp messages.',
      es: 'Lo mismo con los avisos de Inbox de mensajes nuevos de WhatsApp.',
      pt: 'O mesmo com os avisos do Inbox de mensagens novas do WhatsApp.',
    },
  ],
} satisfies ChangelogEntry;
