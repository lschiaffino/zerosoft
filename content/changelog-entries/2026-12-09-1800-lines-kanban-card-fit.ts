import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-09-1800-lines-kanban-card-fit',
  date: '2026-12-09',
  title: {
    en: 'Lines: tighter kanban cards and the board first on the phone',
    es: 'Lines: tarjetas del kanban más justas y el tablero primero en el teléfono',
    pt: 'Lines: cartões do kanban mais justos e o quadro primeiro no celular',
  },
  items: [
    {
      product: 'groups',
      en: 'In the inbox kanban, a card without labels left an empty strip at the bottom, kept for the labels row and the "Move to" button. Each card now ends where its content ends. "Move to" appears over the end of the preview when you hover, focus or tap the card, and nothing on the card moves. On the phone, the "Today" summary above the board is one line with the first thing waiting on you; tap it to see the rest. The board shows as soon as you open the inbox.',
      es: 'En el kanban de la bandeja, una tarjeta sin etiquetas dejaba una franja vacía abajo, guardada para la fila de etiquetas y el botón "Mover a". Ahora cada tarjeta termina donde termina su contenido. "Mover a" aparece encima del final de la vista previa al pasar el mouse, con el foco o en pantallas táctiles, y nada de la tarjeta se mueve. En el teléfono, el resumen "Hoy" arriba del tablero va en una línea con lo primero que te espera; un toque lo abre entero. El tablero se ve apenas entrás a la bandeja.',
      pt: 'No kanban da caixa de entrada, um cartão sem etiquetas deixava uma faixa vazia embaixo, reservada para a linha de etiquetas e o botão "Mover para". Agora cada cartão termina onde termina o seu conteúdo. "Mover para" aparece sobre o final da prévia ao passar o mouse, com o foco ou em telas de toque, e nada no cartão se move. No celular, o resumo "Hoje" acima do quadro fica em uma linha com a primeira coisa que espera por você; um toque abre o resto. O quadro aparece assim que você abre a caixa de entrada.',
    },
  ],
} satisfies ChangelogEntry;
