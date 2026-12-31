import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-20-0420-track-search-issue-text',
  date: '2026-12-20',
  title: {
    en: 'Track: search issues by what their description and comments say',
    es: 'Track: buscá issues por lo que dicen su descripción y sus comentarios',
    pt: 'Track: busque issues pelo que dizem a descrição e os comentários',
  },
  items: [
    {
      product: 'track',
      en: 'Track has a Search page, as in Linear: type what you remember and press Enter, and it finds issues by ID, title, description or comments, across every team you can see. Each result shows the text that matched, with the words marked and whether they are in the description or in a comment. Press / on any Track page without a list to open it (on a list, / still focuses the search of that list), or pick Search issue descriptions and comments in ⌘K. J and K move through the results and Enter opens one.',
      es: 'Track tiene una página Buscar, como en Linear: escribí lo que te acordás y apretá Enter, y encuentra issues por ID, título, descripción o comentarios, en todos los teams que podés ver. Cada resultado muestra el texto que coincide, con las palabras marcadas y si están en la descripción o en un comentario. Apretá / en cualquier página de Track que no tenga una lista para abrirla (en una lista, / sigue enfocando la búsqueda de esa lista), o elegí Buscar en descripciones y comentarios de issues en ⌘K. J y K recorren los resultados y Enter abre uno.',
      pt: 'O Track tem uma página Buscar, como no Linear: digite o que você lembra e aperte Enter, e ela encontra issues por ID, título, descrição ou comentários, em todos os teams que você pode ver. Cada resultado mostra o texto que corresponde, com as palavras marcadas e se estão na descrição ou em um comentário. Aperte / em qualquer página do Track que não tenha uma lista para abri-la (em uma lista, / continua focando a busca dessa lista), ou escolha Buscar em descrições e comentários de issues no ⌘K. J e K percorrem os resultados e Enter abre um.',
    },
  ],
} satisfies ChangelogEntry;
