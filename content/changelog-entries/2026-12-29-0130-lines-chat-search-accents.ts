import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-29-0130-lines-chat-search-accents',
  date: '2026-12-29',
  title: {
    en: 'Lines: search in a chat ignores accents and finds transcribed audios',
    es: 'Lines: buscar en un chat no distingue tildes y encuentra audios transcriptos',
    pt: 'Lines: a busca dentro de um chat ignora acentos e encontra áudios transcritos',
  },
  items: [
    {
      product: 'groups',
      en: 'The search in the chat list already found "crédito" when you typed "credito", but the search inside a chat did not, and "ÉXITO" did not find "éxito". Now the search inside a chat ignores accents and capitals too, like Inbox, and still highlights the word as it was written. It also finds what was said in transcribed audios, marked with a microphone.',
      es: 'La búsqueda de la lista de chats ya encontraba "crédito" si escribías "credito", pero la búsqueda dentro de un chat no, y "ÉXITO" no encontraba "éxito". Ahora buscar dentro de un chat tampoco distingue tildes ni mayúsculas, como en Inbox, y la palabra se sigue resaltando tal como está escrita. También encuentra lo que se dijo en los audios transcriptos, marcados con un micrófono.',
      pt: 'A busca na lista de chats já encontrava "crédito" quando você digitava "credito", mas a busca dentro de um chat não, e "ÉXITO" não encontrava "éxito". Agora a busca dentro de um chat também ignora acentos e maiúsculas, como no Inbox, e a palavra continua destacada do jeito que foi escrita. Ela também encontra o que foi dito nos áudios transcritos, marcados com um microfone.',
    },
  ],
} satisfies ChangelogEntry;
