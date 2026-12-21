import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-21-2300-retro-row-draft',
  date: '2026-12-21',
  title: {
    en: 'Inbox and Lines in Retro: "Draft" reads on the open chat',
    es: 'Inbox y Lines en Retro: "Borrador" se lee en el chat abierto',
    pt: 'Inbox e Lines no Retro: "Rascunho" aparece na conversa aberta',
  },
  items: [
    {
      product: 'inbox',
      en: 'In the Retro look the open chat in the list is a blue selection, and the "Draft:" label stayed in the brand blue on top of it, so you could barely see it. Now it is white like the rest of the row, as is "typing…".',
      es: 'En el aspecto Retro el chat abierto en la lista es una selección azul, y la etiqueta "Borrador:" seguía en el azul de la marca encima, así que casi no se veía. Ahora va en blanco como el resto de la fila, igual que "escribiendo…".',
      pt: 'No visual Retro a conversa aberta na lista é uma seleção azul, e o rótulo "Rascunho:" continuava no azul da marca por cima, então quase não aparecia. Agora fica em branco como o resto da linha, assim como "digitando…".',
    },
    {
      product: 'groups',
      en: 'The same fix for the selected chat in the Lines list.',
      es: 'El mismo arreglo para el chat seleccionado en la lista de Lines.',
      pt: 'A mesma correção para a conversa selecionada na lista do Lines.',
    },
  ],
} satisfies ChangelogEntry;
