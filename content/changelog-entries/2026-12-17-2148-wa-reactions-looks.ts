import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-17-2148-wa-reactions-looks',
  date: '2026-12-17',
  title: {
    en: 'Lines and Inbox: who reacted follows your look',
    es: 'Lines e Inbox: quién reaccionó sigue tu aspecto',
    pt: 'Lines e Inbox: quem reagiu segue o seu visual',
  },
  items: [
    {
      product: 'groups',
      en: 'The box that opens when you click the reactions on a message (a sheet from the bottom on the phone) kept the WhatsApp gray, 16px corners and pill filters in Liquid and Retro. Now it is glass in Liquid and a square window with raised filters in Retro, like the emoji panel. The same in Inbox.',
      es: 'El cuadro que se abre al hacer clic en las reacciones de un mensaje (una hoja desde abajo en el teléfono) quedaba con el gris, la esquina de 16px y los filtros en píldora de WhatsApp en Líquido y en Retro. Ahora es vidrio en Líquido y una ventana cuadrada con filtros en relieve en Retro, como el panel de emojis. Lo mismo en Inbox.',
      pt: 'O quadro que abre ao clicar nas reações de uma mensagem (uma folha de baixo no celular) ficava com o cinza, o canto de 16px e os filtros em pílula do WhatsApp no Líquido e no Retrô. Agora é vidro no Líquido e uma janela quadrada com filtros em relevo no Retrô, como o painel de emojis. O mesmo no Inbox.',
    },
    {
      product: 'inbox',
      en: 'Who reacted to a WhatsApp message follows the Liquid and Retro looks, like in Lines.',
      es: 'Quién reaccionó a un mensaje de WhatsApp sigue los aspectos Líquido y Retro, como en Lines.',
      pt: 'Quem reagiu a uma mensagem do WhatsApp segue os visuais Líquido e Retrô, como no Lines.',
    },
  ],
} satisfies ChangelogEntry;
