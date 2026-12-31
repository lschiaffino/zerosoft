import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-1730-lines-search-excerpt',
  date: '2026-12-28',
  title: {
    en: 'Lines: search shows the match in long messages',
    es: 'Lines: la búsqueda muestra lo encontrado en los mensajes largos',
    pt: 'Lines: a busca mostra o que foi encontrado nas mensagens longas',
  },
  items: [
    {
      product: 'groups',
      en: 'Search finds words with or without accents, so "credito" finds "crédito". In a long message, though, the result only showed the beginning of the text when the accents differed, or when the search had punctuation or the match was a later word, so the match was out of view. Now the result always shows the part of the message with the match, highlighted.',
      es: 'La búsqueda encuentra las palabras con o sin tildes: "credito" encuentra "crédito". Pero en un mensaje largo el resultado mostraba solo el principio del texto cuando las tildes no coincidían, cuando la búsqueda tenía signos o cuando lo encontrado era otra palabra, y lo encontrado quedaba fuera de la vista. Ahora el resultado siempre muestra la parte del mensaje con lo encontrado, resaltado.',
      pt: 'A busca encontra as palavras com ou sem acentos: "credito" encontra "crédito". Mas em uma mensagem longa o resultado mostrava só o começo do texto quando os acentos não batiam, quando a busca tinha pontuação ou quando o que foi encontrado era outra palavra, e isso ficava fora de vista. Agora o resultado sempre mostra a parte da mensagem com o que foi encontrado, destacado.',
    },
  ],
} satisfies ChangelogEntry;
