import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-1700-link-row-actions-fit',
  date: '2026-11-29',
  title: {
    en: 'Link: row actions stay in view on laptop screens',
    es: 'Link: las acciones de cada fila se ven en pantallas de laptop',
    pt: 'Link: as ações de cada linha ficam à vista em telas de notebook',
  },
  items: [
    {
      product: 'link',
      en: 'On a 1280px screen with the sidebar open, the links list was wider than its frame, so the delete button and its confirmation sat past the edge and needed a sideways scroll. The text columns are now a bit narrower there, and the row actions stay pinned to the right edge when the table still has to scroll.',
      es: 'En una pantalla de 1280px con el sidebar abierto, la lista de links era más ancha que su marco: el botón de borrar y su confirmación quedaban pasados del borde y había que scrollear de costado. Ahí las columnas de texto ahora son un poco más angostas, y las acciones de la fila quedan fijas a la derecha cuando la tabla igual tiene que scrollear.',
      pt: 'Em uma tela de 1280px com a barra lateral aberta, a lista de links era mais larga que o quadro: o botão de excluir e a confirmação ficavam além da borda e era preciso rolar para o lado. Agora as colunas de texto ficam um pouco mais estreitas ali, e as ações da linha ficam fixas à direita quando a tabela ainda precisa rolar.',
    },
  ],
} satisfies ChangelogEntry;
