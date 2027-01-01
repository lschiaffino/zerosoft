import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-1730-crew-terminal-ctrl-k',
  date: '2026-12-31',
  title: {
    en: 'Crew: Ctrl+K opens search from the terminal',
    es: 'Crew: Ctrl+K abre la búsqueda desde la terminal',
    pt: 'Crew: Ctrl+K abre a busca a partir do terminal',
  },
  items: [
    {
      product: 'crew',
      en: 'On Windows and Linux, Ctrl+K now opens search while a Crew terminal has focus, as Cmd+K already did on Mac. Before, the terminal took the key and search did not open.',
      es: 'En Windows y Linux, Ctrl+K ahora abre la búsqueda con el foco en una terminal de Crew, como ya hacía Cmd+K en Mac. Antes la terminal se quedaba con la tecla y la búsqueda no abría.',
      pt: 'No Windows e no Linux, Ctrl+K agora abre a busca com o foco em um terminal do Crew, como o Cmd+K já fazia no Mac. Antes o terminal ficava com a tecla e a busca não abria.',
    },
  ],
} satisfies ChangelogEntry;
