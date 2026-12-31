import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-1240-wa-keyboard-settings',
  date: '2026-12-28',
  title: {
    en: 'Lines and Inbox: keyboard settings like WhatsApp Web',
    es: 'Lines e Inbox: ajustes del teclado como WhatsApp Web',
    pt: 'Lines e Inbox: ajustes do teclado como o WhatsApp Web',
  },
  items: [
    {
      product: 'groups',
      en: 'Settings › Display has a Keyboard group with the three options from WhatsApp Web. Turn off "Enter sends the message" and Enter adds a new line, so you send with the button or ⌘/Ctrl+Enter. Turn on "Replace text with emoji" and :) becomes 🙂 as you type, and :D or <3 change after the space. "Check spelling while you type" turns the browser spell check on or off. They apply to the chat box and to photo captions.',
      es: 'Ajustes › Visualización tiene un grupo Teclado con las tres opciones de WhatsApp Web. Con "Enter manda el mensaje" apagado, Enter hace un renglón nuevo y se manda con el botón o con ⌘/Ctrl+Enter. Con "Reemplazar texto por emojis" prendido, :) se vuelve 🙂 mientras escribís, y :D o <3 cambian después del espacio. "Revisar la ortografía mientras escribís" prende o apaga el corrector del navegador. Valen en el campo del chat y en el texto de las fotos.',
      pt: 'Ajustes › Visualização tem um grupo Teclado com as três opções do WhatsApp Web. Com "Enter envia a mensagem" desligado, Enter cria uma nova linha e você envia com o botão ou com ⌘/Ctrl+Enter. Com "Substituir texto por emojis" ligado, :) vira 🙂 enquanto você digita, e :D ou <3 mudam depois do espaço. "Verificar a ortografia enquanto você digita" liga ou desliga o corretor do navegador. Valem no campo da conversa e na legenda das fotos.',
    },
    {
      product: 'inbox',
      en: 'The same Keyboard options in Settings › Display for WhatsApp chats: Enter sends or adds a line, text to emoji, and spell check. One setting for both apps.',
      es: 'Las mismas opciones de Teclado en Ajustes › Visualización para los chats de WhatsApp: Enter manda o hace un renglón, texto a emoji y ortografía. Un solo ajuste para las dos apps.',
      pt: 'As mesmas opções de Teclado em Ajustes › Visualização para as conversas do WhatsApp: Enter envia ou cria uma linha, texto para emoji e ortografia. Um só ajuste para os dois apps.',
    },
  ],
} satisfies ChangelogEntry;
