import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-28-track-releases-board',
  date: '2026-11-28',
  title: {
    en: 'Track: drag issues into a release',
    es: 'Track: arrastrá issues a un release',
    pt: 'Track: arraste issues para um release',
  },
  items: [
    {
      product: 'track',
      en: 'Grouped by Release, a list or board takes dropped issues: drag one (or your selection) into a release to add it, or into "No release" to take it out; ⌘Z undoes it. Only issues of the release\'s team join it. The selection bar has a Release button when the selected issues share a team with releases. The Releases page and the release picker update on their own when someone else creates, renames or deletes a release.',
      es: 'Agrupados por Release, la lista y el tablero aceptan issues arrastrados: soltá uno (o tu selección) en un release para sumarlo, o en "Sin release" para sacarlo; ⌘Z lo deshace. Solo entran los issues del team del release. La barra de selección tiene un botón Release cuando los seleccionados son de un mismo team con releases. La página de Releases y el selector de release se ponen al día solos cuando otra persona crea, renombra o borra un release.',
      pt: 'Agrupados por Release, a lista e o quadro aceitam issues arrastados: solte um (ou sua seleção) em um release para adicioná-lo, ou em "Sem release" para tirá-lo; ⌘Z desfaz. Só entram os issues do team do release. A barra de seleção tem um botão Release quando os selecionados são de um mesmo team com releases. A página de Releases e o seletor de release se atualizam sozinhos quando outra pessoa cria, renomeia ou apaga um release.',
    },
  ],
} satisfies ChangelogEntry;
