import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-26-0232-wa-retro-first-up-tags',
  date: '2026-12-26',
  title: {
    en: 'First up in Retro: VIP and Question read as labels',
    es: 'Lo primero en Retro: VIP y Pregunta se leen como etiquetas',
    pt: 'Primeiro no Retrô: VIP e Pergunta aparecem como etiquetas',
  },
  items: [
    {
      product: 'groups',
      en: 'With the light Retro look, the VIP, Question and Yours labels in First up had the same gray as the card and showed as loose text. They are now raised labels like the dates in a chat.',
      es: 'Con el aspecto Retro claro, las etiquetas VIP, Pregunta y Tuyo de Lo primero tenían el mismo gris que la tarjeta y se veían como texto suelto. Ahora son rótulos en relieve como las fechas de un chat.',
      pt: 'Com a aparência Retrô clara, as etiquetas VIP, Pergunta e Sua em Primeiro tinham o mesmo cinza do cartão e pareciam texto solto. Agora são rótulos em relevo como as datas de uma conversa.',
    },
    {
      product: 'inbox',
      en: 'The same in Inbox.',
      es: 'Lo mismo en Inbox.',
      pt: 'O mesmo no Inbox.',
    },
  ],
} satisfies ChangelogEntry;
