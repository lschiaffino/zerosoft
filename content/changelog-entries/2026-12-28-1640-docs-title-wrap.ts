import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-1640-docs-title-wrap',
  date: '2026-12-28',
  title: {
    en: 'Docs: long page titles use the full width',
    es: 'Docs: los títulos largos usan todo el ancho',
    pt: 'Docs: títulos longos usam toda a largura',
  },
  items: [
    {
      product: 'docs',
      en: 'A long page title now fills the width of the page instead of breaking into short lines, and the lines above no longer jump around while you type it. In the page menu, the word count keeps "1 min read" together.',
      es: 'Un título largo ahora llena el ancho de la página en vez de cortarse en líneas cortas, y mientras lo escribís las líneas de arriba ya no saltan. En el menú de la página, el conteo de palabras deja "1 min de lectura" junto.',
      pt: 'Um título longo agora preenche a largura da página em vez de quebrar em linhas curtas, e as linhas de cima não pulam mais enquanto você digita. No menu da página, a contagem de palavras mantém "1 min de leitura" junto.',
    },
  ],
} satisfies ChangelogEntry;
