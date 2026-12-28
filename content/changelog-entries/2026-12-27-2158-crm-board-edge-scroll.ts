import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-27-crm-board-edge-scroll',
  date: '2026-12-27',
  title: {
    en: 'CRM: drag a deal to the edge of the board and it scrolls',
    es: 'CRM: arrastrá un deal al borde del tablero y se corre',
    pt: 'CRM: arraste um negócio até a borda do quadro e ele rola',
  },
  items: [
    {
      product: 'crm',
      en: 'On the deals board, holding a card near the left or right edge now scrolls the board sideways, and near the top or bottom of the screen it scrolls the page. Stages that didn\'t fit on the screen, often Won and Lost, can now be reached by dragging. Before, the board stayed put while you held a card.',
      es: 'En el tablero de deals, si tenés una tarjeta agarrada cerca del borde izquierdo o derecho, el tablero ahora se corre de costado, y cerca de arriba o de abajo de la pantalla se mueve la página. Así llegás arrastrando a las etapas que no entraban en la pantalla, muchas veces Ganado y Perdido. Antes el tablero quedaba quieto mientras tenías la tarjeta.',
      pt: 'No quadro de negócios, segurar um cartão perto da borda esquerda ou direita agora rola o quadro para o lado, e perto do topo ou do fim da tela rola a página. As etapas que não cabiam na tela, muitas vezes Ganho e Perdido, agora são alcançadas arrastando. Antes o quadro ficava parado enquanto você segurava o cartão.',
    },
  ],
} satisfies ChangelogEntry;
