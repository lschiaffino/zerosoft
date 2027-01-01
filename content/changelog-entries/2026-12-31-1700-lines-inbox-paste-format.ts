import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-1700-lines-inbox-paste-format',
  date: '2026-12-31',
  title: {
    en: 'Lines and Inbox: text pasted with formatting keeps it, in WhatsApp format',
    es: 'Lines e Inbox: el texto con formato que pegás lo mantiene, con el formato de WhatsApp',
    pt: 'Lines e Inbox: o texto colado com formatação a mantém, no formato do WhatsApp',
  },
  items: [
    {
      product: 'groups',
      en: 'Pasting an answer copied from ChatGPT, Claude or Gemini no longer leaves ** and ### in the message: bold, titles, lists and links turn into WhatsApp bold, italics, "- " lists and "text (link)". Text copied from Google Docs, Word or a web page keeps its bold, italics, strikethrough and lists too. One Ctrl/⌘+Z goes back to how the field was, and Ctrl/⌘+Shift+V pastes the text as it is.',
      es: 'Pegar una respuesta copiada de ChatGPT, Claude o Gemini ya no deja ** ni ### en el mensaje: negritas, títulos, listas y links pasan a la negrita, la cursiva, las listas con "- " y "texto (link)" de WhatsApp. Lo que copiás de Google Docs, Word o una página también mantiene negrita, cursiva, tachado y listas. Un Ctrl/⌘+Z deja el campo como estaba, y Ctrl/⌘+Shift+V pega el texto tal cual.',
      pt: 'Colar uma resposta copiada do ChatGPT, Claude ou Gemini não deixa mais ** nem ### na mensagem: negrito, títulos, listas e links viram o negrito, o itálico, as listas com "- " e "texto (link)" do WhatsApp. O que você copia do Google Docs, Word ou de uma página também mantém negrito, itálico, tachado e listas. Um Ctrl/⌘+Z deixa o campo como estava, e Ctrl/⌘+Shift+V cola o texto como está.',
    },
    {
      product: 'inbox',
      en: 'In WhatsApp chats, text pasted from an AI answer, Google Docs, Word or a web page keeps its bold, italics and lists in WhatsApp format.',
      es: 'En los chats de WhatsApp, el texto que pegás de una respuesta de IA, Google Docs, Word o una página mantiene negrita, cursiva y listas con el formato de WhatsApp.',
      pt: 'Nas conversas do WhatsApp, o texto colado de uma resposta de IA, Google Docs, Word ou uma página mantém negrito, itálico e listas no formato do WhatsApp.',
    },
  ],
} satisfies ChangelogEntry;
