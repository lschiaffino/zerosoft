import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-24-1711-board-template-locks',
  date: '2026-12-24',
  title: {
    en: 'Board: template columns stay put',
    es: 'Board: las columnas de las plantillas no se mueven',
    pt: 'Board: as colunas dos modelos ficam no lugar',
  },
  items: [
    {
      product: 'board',
      en: 'New boards from the retro, kanban, roadmap, SWOT, priority matrix, customer journey, lean canvas and story map templates start with their columns, quadrants, lanes and headers locked. Dragging across a column now selects the stickies on it instead of moving the column. To change the layout, right click a locked shape and choose Unlock, or press Cmd+Shift+L (Ctrl+Shift+L on Windows and Linux). The shortcut is listed in the Board shortcuts sheet.',
      es: 'Las pizarras nuevas desde las plantillas de retro, kanban, roadmap, FODA, matriz de prioridades, customer journey, lean canvas y mapa de historias arrancan con sus columnas, cuadrantes, carriles y encabezados bloqueados. Arrastrar sobre una columna ahora selecciona los stickies que tiene en vez de moverla. Para cambiar el armado, hacé clic derecho sobre una forma bloqueada y elegí Desbloquear, o tocá Cmd+Shift+L (Ctrl+Shift+L en Windows y Linux). El atajo figura en la hoja de atajos de Board.',
      pt: 'Os quadros novos criados com os modelos de retro, kanban, roadmap, SWOT, matriz de prioridades, jornada do cliente, lean canvas e mapa de histórias já vêm com colunas, quadrantes, raias e cabeçalhos bloqueados. Arrastar sobre uma coluna agora seleciona os stickies dela em vez de movê-la. Para mudar o layout, clique com o botão direito numa forma bloqueada e escolha Desbloquear, ou use Cmd+Shift+L (Ctrl+Shift+L no Windows e Linux). O atalho aparece na folha de atalhos do Board.',
    },
  ],
} satisfies ChangelogEntry;
