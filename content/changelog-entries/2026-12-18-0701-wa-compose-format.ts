import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-18-0701-wa-compose-format',
  date: '2026-12-18',
  title: {
    en: 'Lines and Inbox: format text while you write, like WhatsApp Web',
    es: 'Lines e Inbox: dar formato al texto mientras escribís, como en WhatsApp Web',
    pt: 'Lines e Inbox: formatar o texto enquanto você escreve, como no WhatsApp Web',
  },
  items: [
    {
      product: 'groups',
      en: 'Select text in a chat and a bar shows up above the field with bold, italic, strikethrough, monospace, inline code, bulleted and numbered lists and quote. Apply one again to remove it. From the keyboard: Ctrl/⌘+B, I, Shift+X and Shift+M, and Ctrl/⌘+Z undoes. The message goes out with WhatsApp formatting, so it looks the same on the phone.',
      es: 'Elegí texto en un chat y aparece una barra arriba del campo con negrita, cursiva, tachado, monoespaciado, código, viñetas, lista numerada y cita. Aplicar lo mismo otra vez lo saca. Desde el teclado: Ctrl/⌘+B, I, Shift+X y Shift+M, y Ctrl/⌘+Z lo deshace. El mensaje sale con el formato de WhatsApp, así en el teléfono se ve igual.',
      pt: 'Selecione texto em uma conversa e aparece uma barra acima do campo com negrito, itálico, tachado, monoespaçado, código, lista com marcadores, lista numerada e citação. Aplicar o mesmo de novo remove. Pelo teclado: Ctrl/⌘+B, I, Shift+X e Shift+M, e Ctrl/⌘+Z desfaz. A mensagem sai com a formatação do WhatsApp, então no celular fica igual.',
    },
    {
      product: 'inbox',
      en: 'In WhatsApp chats, selecting text shows the same formatting bar as in Lines, with the same keyboard shortcuts.',
      es: 'En los chats de WhatsApp, elegir texto muestra la misma barra de formato que en Lines, con los mismos atajos de teclado.',
      pt: 'Nas conversas do WhatsApp, selecionar texto mostra a mesma barra de formatação do Lines, com os mesmos atalhos de teclado.',
    },
  ],
} satisfies ChangelogEntry;
