import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-04-0900-track-slack-asks-pause',
  date: '2026-12-04',
  title: {
    en: 'Track: Slack requests paused for new channels',
    es: 'Track: los pedidos desde Slack, en pausa para canales nuevos',
    pt: 'Track: pedidos pelo Slack em pausa para canais novos',
  },
  items: [
    {
      product: 'track',
      en: 'Setting up new channels for requests from Slack is paused for now while we make some changes. Channels already set up keep working when only one workspace is connected to that Slack, and can be removed.',
      es: 'Configurar canales nuevos para pedidos desde Slack queda en pausa por ahora mientras hacemos unos cambios. Los canales que ya estaban siguen andando cuando hay un solo workspace conectado a ese Slack, y se pueden quitar.',
      pt: 'Configurar canais novos para pedidos pelo Slack fica em pausa por enquanto enquanto fazemos algumas mudanças. Os canais que já existiam continuam funcionando quando há um só workspace conectado a esse Slack, e podem ser removidos.',
    },
  ],
} satisfies ChangelogEntry;
