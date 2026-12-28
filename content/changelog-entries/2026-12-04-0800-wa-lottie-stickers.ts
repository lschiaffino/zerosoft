import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-04-0800-wa-lottie-stickers',
  date: '2026-12-04',
  title: {
    en: 'Lines and Inbox: animated WhatsApp stickers made with Lottie now play',
    es: 'Lines e Inbox: los stickers animados de WhatsApp hechos con Lottie ahora se reproducen',
    pt: 'Lines e Inbox: as figurinhas animadas do WhatsApp feitas com Lottie agora tocam',
  },
  items: [
    {
      product: 'groups',
      en: 'Lottie stickers (animated stickers made in WhatsApp) used to show as an empty sticker. Now they play in the chat, small and without a bubble like any sticker. The player loads only when one of these stickers shows up. With reduced motion turned on, the sticker stays on its first frame. If the file can\'t be opened, you see the sticker placeholder as before.',
      es: 'Los stickers Lottie (stickers animados hechos en WhatsApp) se veían como un sticker vacío. Ahora se reproducen en el chat, chicos y sin burbuja como cualquier sticker. El reproductor se carga solo cuando aparece uno de estos stickers. Con movimiento reducido, el sticker queda quieto en su primer cuadro. Si el archivo no se puede abrir, se ve el lugar del sticker como antes.',
      pt: 'As figurinhas Lottie (figurinhas animadas feitas no WhatsApp) apareciam como uma figurinha vazia. Agora elas tocam na conversa, pequenas e sem balão como qualquer figurinha. O player carrega só quando aparece uma dessas figurinhas. Com movimento reduzido, a figurinha fica parada no primeiro quadro. Se o arquivo não abrir, aparece o espaço da figurinha como antes.',
    },
    {
      product: 'inbox',
      en: 'The same in Inbox: Lottie stickers from WhatsApp play in the chat, still with reduced motion.',
      es: 'Lo mismo en Inbox: los stickers Lottie de WhatsApp se reproducen en el chat, quietos con movimiento reducido.',
      pt: 'O mesmo no Inbox: as figurinhas Lottie do WhatsApp tocam na conversa, paradas com movimento reduzido.',
    },
  ],
} satisfies ChangelogEntry;
