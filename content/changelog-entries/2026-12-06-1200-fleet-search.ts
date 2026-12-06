import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-06-fleet-search',
  date: '2026-12-06',
  title: {
    en: 'Fleet: search your pull requests and deploys',
    es: 'Fleet: buscá en tus pull requests y deploys',
    pt: 'Fleet: busque nos seus pull requests e deploys',
  },
  items: [
    {
      product: 'fleet',
      en: 'The Pull requests and Deploys pages have a search box. Type words from the title, the number, the author, the branch or the commit, and the list narrows as you type. It works together with the existing filters.',
      es: 'Las páginas de Pull requests y Deploys tienen un buscador. Escribí palabras del título, el número, el autor, la rama o el commit, y la lista se reduce mientras escribís. Funciona junto con los filtros que ya había.',
      pt: 'As páginas de Pull requests e Deploys têm uma busca. Digite palavras do título, o número, o autor, o branch ou o commit, e a lista diminui enquanto você digita. Funciona junto com os filtros que já existiam.',
    },
  ],
} satisfies ChangelogEntry;
