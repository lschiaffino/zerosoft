import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-17-1230-design-position-fields',
  date: '2026-12-17',
  title: {
    en: 'Design: exact size and position',
    es: 'Design: tamaño y posición exactos',
    pt: 'Design: tamanho e posição exatos',
  },
  items: [
    {
      product: 'design',
      en: 'Position in the toolbar now has X, Y, width, height and rotation fields for the selected element, with a switch to keep proportions. Type a value and press Enter to place things to the pixel.',
      es: 'Posición, en la barra de herramientas, ahora tiene campos de X, Y, ancho, alto y giro para el elemento elegido, con un interruptor para mantener las proporciones. Escribí un valor y apretá Enter para ubicar las cosas al píxel.',
      pt: 'Posição, na barra de ferramentas, agora tem campos de X, Y, largura, altura e rotação para o elemento selecionado, com uma chave para manter as proporções. Digite um valor e aperte Enter para posicionar ao pixel.',
    },
  ],
} satisfies ChangelogEntry;
