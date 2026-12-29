import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-29-1330-track-back-returns-to-row',
  date: '2026-12-29',
  title: {
    en: 'Track: Back from an issue returns to the row you opened',
    es: 'Track: Atrás desde un issue vuelve a la fila que abriste',
    pt: 'Track: Voltar de um issue leva à linha que você abriu',
  },
  items: [
    {
      product: 'track',
      en: "When you open an issue from a list or a board and go back with the browser's Back button, a trackpad swipe or your phone's back gesture, the issue you opened is marked and in view again, the same as with Esc. Before, a long list came back at the top and you had to scroll to find your place.",
      es: 'Cuando abrís un issue desde una lista o un tablero y volvés con el botón Atrás del navegador, el gesto del trackpad o el gesto de volver del celular, el issue que abriste queda marcado y a la vista, igual que con Esc. Antes, una lista larga volvía arriba de todo y tenías que bajar a buscar dónde estabas.',
      pt: 'Quando você abre um issue a partir de uma lista ou de um quadro e volta com o botão Voltar do navegador, o gesto do trackpad ou o gesto de voltar do celular, o issue que você abriu fica marcado e à vista, igual a com Esc. Antes, uma lista longa voltava para o topo e você tinha que descer para achar onde estava.',
    },
  ],
} satisfies ChangelogEntry;
