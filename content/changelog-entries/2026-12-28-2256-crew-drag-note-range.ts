import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-2256-crew-drag-note-range',
  date: '2026-12-28',
  title: {
    en: 'Crew: drag the + to note a range of lines',
    es: 'Crew: arrastrá el + para anotar varias líneas',
    pt: 'Crew: arraste o + para anotar várias linhas',
  },
  items: [
    {
      product: 'crew',
      en: 'In the diff of a task, press the + of a line and drag it up or down to another line. The lines you cover are highlighted, and when you let go the note opens on that range, ready to type. The range stops at the edge of the block and at 30 lines. A plain click still opens a note on one line, and Shift + click and the buttons to add the line above or below work as before. On a touch screen dragging keeps scrolling the page, so use the buttons there.',
      es: 'En el diff de una tarea, apretá el + de una línea y arrastralo hacia arriba o abajo hasta otra. Las líneas que cubrís se marcan, y al soltar se abre la nota sobre ese rango, lista para escribir. El rango se corta en el borde del bloque y en 30 líneas. Un clic solo sigue abriendo una nota en una línea, y Shift + clic y los botones para sumar la línea de arriba o la de abajo funcionan igual que antes. En una pantalla táctil arrastrar sigue moviendo la página, así que ahí usá los botones.',
      pt: 'No diff de uma tarefa, pressione o + de uma linha e arraste para cima ou para baixo até outra. As linhas que você cobre ficam marcadas e, ao soltar, a nota abre sobre esse intervalo, pronta para escrever. O intervalo para na borda do bloco e em 30 linhas. Um clique simples continua abrindo uma nota em uma linha, e Shift + clique e os botões para somar a linha de cima ou a de baixo funcionam como antes. Numa tela de toque arrastar continua rolando a página, então use os botões.',
    },
  ],
} satisfies ChangelogEntry;
