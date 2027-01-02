import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-02-docs-markdown-export-inline',
  date: '2027-01-02',
  title: {
    en: 'Docs: Markdown exports look right in any viewer',
    es: 'Docs: el Markdown exportado se ve bien en cualquier visor',
    pt: 'Docs: o Markdown exportado aparece certo em qualquer visualizador',
  },
  items: [
    {
      product: 'docs',
      en: 'When you exported a page to Markdown, copied it as Markdown or read it through the API, inline code came out with stray backslashes (snake_case showed as snake\\_case), bold text that ended in a space showed its asterisks, and a paragraph that started with “2027.” turned into a numbered list. Inline code now comes out as you wrote it, spaces at the edge of bold, italic or strikethrough move outside the marks, italic in the middle of a word shows, and text that only looks like a list, heading or quote stays text.',
      es: 'Cuando exportabas una página a Markdown, la copiabas como Markdown o la leías por la API, el código en línea salía con barras de más (snake_case quedaba snake\\_case), la negrita que terminaba en un espacio mostraba los asteriscos y un párrafo que empezaba con “2027.” se volvía una lista numerada. Ahora el código en línea sale como lo escribiste, los espacios del borde de una negrita, cursiva o tachado quedan afuera de las marcas, la cursiva en medio de una palabra se ve y el texto que solo parece una lista, un título o una cita sigue siendo texto.',
      pt: 'Quando você exportava uma página para Markdown, copiava como Markdown ou lia pela API, o código em linha saía com barras a mais (snake_case virava snake\\_case), o negrito que terminava num espaço mostrava os asteriscos e um parágrafo que começava com “2027.” virava uma lista numerada. Agora o código em linha sai como você escreveu, os espaços na borda de um negrito, itálico ou tachado ficam fora das marcas, o itálico no meio de uma palavra aparece e o texto que só parece uma lista, um título ou uma citação continua sendo texto.',
    },
  ],
} satisfies ChangelogEntry;
