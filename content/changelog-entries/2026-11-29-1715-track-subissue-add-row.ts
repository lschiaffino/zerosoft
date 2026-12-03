import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-track-subissue-add-row',
  date: '2026-11-29',
  title: {
    en: 'Track: add sub-issues from a row at the end of the list',
    es: 'Track: sub-issues nuevos desde una fila al final de la lista',
    pt: 'Track: sub-issues novos a partir de uma linha no fim da lista',
  },
  items: [
    {
      product: 'track',
      en: 'Inside an issue, the sub-issues list now ends in an "Add sub-issue" row, like the "New issue" row of a list. Click it (or press Enter on it), type a title and press Enter: the sub-issue is created at the bottom and the field stays open for the next one. Esc closes it and leaves you on the row. The + at the top and ⌘⇧O still work.',
      es: 'Dentro de un issue, la lista de sub-issues ahora termina en una fila "Agregar sub-issue", como la fila "Nuevo issue" de una lista. Hacé clic (o Enter sobre ella), escribí un título y apretá Enter: el sub-issue se crea abajo de todo y el campo queda abierto para el siguiente. Esc lo cierra y te deja en la fila. El + de arriba y ⌘⇧O siguen andando.',
      pt: 'Dentro de um issue, a lista de sub-issues agora termina em uma linha "Adicionar sub-issue", como a linha "Novo issue" de uma lista. Clique nela (ou Enter sobre ela), digite um título e pressione Enter: o sub-issue é criado no fim e o campo fica aberto para o próximo. Esc fecha e deixa você na linha. O + de cima e ⌘⇧O continuam funcionando.',
    },
  ],
} satisfies ChangelogEntry;
