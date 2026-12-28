import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-crm-board-undo-move',
  date: '2026-12-28',
  title: {
    en: 'CRM: undo a stage change on the deal board',
    es: 'CRM: deshacer un cambio de etapa en el board de deals',
    pt: 'CRM: desfazer uma mudança de etapa no quadro de negócios',
  },
  items: [
    {
      product: 'crm',
      en: 'When you move a deal to another open stage on the board (dragging it, with the keyboard or with Move to), a notice offers Undo for 8 seconds. ⌘Z or Ctrl+Z works too. Undo puts the deal back in the stage and spot it came from, and the wrong step is removed from its stage history, so time in stage and the deal journey report stay right. Moves to won or lost still ask first in their own dialog.',
      es: 'Cuando pasás un deal a otra etapa abierta en el board (arrastrándolo, con el teclado o con Mover a), un aviso ofrece Deshacer durante 8 segundos. También anda ⌘Z o Ctrl+Z. Deshacer vuelve el deal a la etapa y al lugar de donde salió, y el paso equivocado se borra de su historial de etapas, así el tiempo en etapa y el reporte de recorrido de deals quedan bien. Pasar a ganado o perdido sigue pidiendo confirmación en su diálogo.',
      pt: 'Quando você move um negócio para outra etapa aberta no quadro (arrastando, pelo teclado ou com Mover para), um aviso oferece Desfazer por 8 segundos. ⌘Z ou Ctrl+Z também funcionam. Desfazer devolve o negócio à etapa e ao lugar de onde saiu, e o passo errado sai do histórico de etapas, assim o tempo na etapa e o relatório de jornada dos negócios ficam certos. Mover para ganho ou perdido continua pedindo confirmação no seu diálogo.',
    },
  ],
} satisfies ChangelogEntry;
