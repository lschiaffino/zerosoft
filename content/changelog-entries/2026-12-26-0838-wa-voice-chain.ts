import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-26-0838-wa-voice-chain',
  date: '2026-12-26',
  title: {
    en: 'Lines and Inbox: voice notes in a row play one after another',
    es: 'Lines e Inbox: las notas de voz seguidas suenan una detrás de otra',
    pt: 'Lines e Inbox: mensagens de voz seguidas tocam uma depois da outra',
  },
  items: [
    {
      product: 'groups',
      en: 'Like WhatsApp: when a voice note ends and the next message in the chat is also a voice note, it starts on its own, and so on until a message of another kind. Pausing stops the run. The speed you pick (1×, 1.5× or 2×) now applies to every voice note, also the ones already on screen.',
      es: 'Como en WhatsApp: cuando termina una nota de voz y el mensaje que sigue en el chat también es una nota de voz, arranca sola, y así hasta un mensaje de otro tipo. Pausar corta la tanda. La velocidad que elegís (1×, 1,5× o 2×) ahora vale para todas las notas de voz, también las que ya estaban en pantalla.',
      pt: 'Como no WhatsApp: quando uma mensagem de voz termina e a próxima mensagem da conversa também é de voz, ela começa sozinha, e assim até uma mensagem de outro tipo. Pausar interrompe a sequência. A velocidade escolhida (1×, 1,5× ou 2×) agora vale para todas as mensagens de voz, também as que já estavam na tela.',
    },
    {
      product: 'inbox',
      en: 'The same in WhatsApp chats in Inbox.',
      es: 'Lo mismo en los chats de WhatsApp de Inbox.',
      pt: 'O mesmo nas conversas de WhatsApp do Inbox.',
    },
  ],
} satisfies ChangelogEntry;
