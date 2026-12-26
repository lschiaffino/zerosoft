import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-17-1712-board-list-thumbs',
  date: '2026-12-17',
  title: {
    en: 'Board: every board in the list shows a preview',
    es: 'Board: todas las pizarras de la lista muestran una vista previa',
    pt: 'Board: todos os quadros da lista mostram uma prévia',
  },
  items: [
    {
      product: 'board',
      en: 'A board created from a template now shows its preview in the list right away, also when it comes from the API, an agent, or a template you clicked and left before the editor loaded. The same goes for imported .excalidraw files. Before, those boards showed an empty tile until someone opened them. When you open the board, the preview is redrawn from the real canvas.',
      es: 'Una pizarra creada desde una plantilla ahora muestra su vista previa en la lista enseguida, también si viene de la API, de un agente o de una plantilla que tocaste y dejaste antes de que cargara el editor. Lo mismo con los archivos .excalidraw importados. Antes esas pizarras mostraban un recuadro vacío hasta que alguien las abría. Al abrir la pizarra, la vista previa se vuelve a dibujar desde el lienzo real.',
      pt: 'Um quadro criado a partir de um modelo agora mostra a prévia na lista na hora, também quando vem da API, de um agente ou de um modelo que você clicou e deixou antes de o editor carregar. O mesmo vale para arquivos .excalidraw importados. Antes esses quadros mostravam um espaço vazio até alguém abri-los. Ao abrir o quadro, a prévia é desenhada de novo a partir da tela real.',
    },
  ],
} satisfies ChangelogEntry;
