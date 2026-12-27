import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-1500-docs-cell-text-color',
  date: '2026-12-25',
  title: {
    en: 'Docs: text color inside table cells',
    es: 'Docs: color de texto dentro de las celdas de una tabla',
    pt: 'Docs: cor de texto dentro das células de uma tabela',
  },
  items: [
    {
      product: 'docs',
      en: 'Select text in a table cell and the format bar now has a color button: nine text colors and nine highlight colors, the same ones used in the rest of the page. Default removes the color.',
      es: 'Seleccioná texto en una celda y la barra de formato ahora tiene un botón de color: nueve colores de texto y nueve de resaltado, los mismos del resto de la página. Predeterminado saca el color.',
      pt: 'Selecione texto em uma célula e a barra de formato agora tem um botão de cor: nove cores de texto e nove de destaque, as mesmas do resto da página. Padrão remove a cor.',
    },
    {
      product: 'docs',
      en: 'Fixed: the HTML export lost text colors, highlights and block colors. The exported file now keeps them, in light and dark.',
      es: 'Arreglado: el export a HTML perdía los colores de texto, los resaltados y los colores de bloque. El archivo exportado ahora los conserva, en claro y en oscuro.',
      pt: 'Corrigido: a exportação em HTML perdia as cores de texto, os destaques e as cores de bloco. O arquivo exportado agora mantém tudo, em claro e escuro.',
    },
  ],
} satisfies ChangelogEntry;
