import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-14-2002-lines-line-labels',
  date: '2026-12-14',
  title: {
    en: 'Lines: each line shows its name and last digits',
    es: 'Lines: cada línea muestra su nombre y sus últimos dígitos',
    pt: 'Lines: cada linha mostra o nome e os últimos dígitos',
  },
  items: [
    {
      product: 'groups',
      en: 'The line picker in the inbox now shows the chosen line the same way as the list: its name and the last digits of the number. A line you never named shows its phone number, and a line that was never linked says "Not connected". The chat list, the board, filters and Settings use the same name.',
      es: 'El selector de línea de la bandeja ahora muestra la línea elegida igual que la lista: su nombre y los últimos dígitos del número. Una línea sin nombre muestra su teléfono, y una que nunca se vinculó dice "Sin conectar". La lista de chats, el tablero, los filtros y Ajustes usan el mismo nombre.',
      pt: 'O seletor de linha da caixa de entrada agora mostra a linha escolhida igual à lista: o nome e os últimos dígitos do número. Uma linha sem nome mostra o telefone, e uma que nunca foi vinculada diz "Não conectada". A lista de conversas, o quadro, os filtros e as Configurações usam o mesmo nome.',
    },
  ],
} satisfies ChangelogEntry;
