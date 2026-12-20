import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-20-0340-docs-search-lands',
  date: '2026-12-20',
  title: {
    en: 'Docs: search opens the page at the place where your words are',
    es: 'Docs: la búsqueda abre la página en el lugar donde están tus palabras',
    pt: 'Docs: a busca abre a página no lugar onde estão as suas palavras',
  },
  items: [
    {
      product: 'docs',
      en: 'Searching pages with Cmd+P now takes you to the paragraph that matched: the page opens scrolled to that block and marks it for a moment, also when the match is on the page you already have open. The preview under each result shows the text around your words instead of the start of the page, and pages that contain the exact phrase come before pages that only have the words apart.',
      es: 'Buscar páginas con Cmd+P ahora te lleva al párrafo que coincidió: la página se abre en ese bloque y lo marca un momento, también cuando la coincidencia está en la página que ya tenés abierta. La vista previa de cada resultado muestra el texto alrededor de tus palabras en vez del principio de la página, y las páginas que tienen la frase exacta van antes que las que solo tienen las palabras sueltas.',
      pt: 'Buscar páginas com Cmd+P agora leva você ao parágrafo que coincidiu: a página abre nesse bloco e o marca por um momento, também quando a coincidência está na página que já está aberta. A prévia de cada resultado mostra o texto ao redor das suas palavras em vez do começo da página, e as páginas que têm a frase exata vêm antes das que só têm as palavras separadas.',
    },
  ],
} satisfies ChangelogEntry;
