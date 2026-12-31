import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-0530-docs-restore-block-live',
  date: '2026-12-31',
  title: {
    en: 'Docs: History keeps up with the page after you restore a block',
    es: 'Docs: el historial sigue a la página después de restaurar un bloque',
    pt: 'Docs: o histórico acompanha a página depois de restaurar um bloco',
  },
  items: [
    {
      product: 'docs',
      en: 'After restoring one block from History › Compare with now, undoing it with Cmd+Z, or editing the page, used to leave the comparison showing the block as restored, with no button to restore it again. The comparison now follows the page as it is: the "Block restored" note goes away and the block can be restored again.',
      es: 'Después de restaurar un bloque desde Historial › Comparar con la actual, si lo deshacías con Cmd+Z o editabas la página, la comparación lo seguía mostrando como restaurado y sin el botón para restaurarlo otra vez. Ahora la comparación sigue a la página como está: el aviso "Bloque restaurado" se va y el bloque se puede restaurar de nuevo.',
      pt: 'Depois de restaurar um bloco em Histórico › Comparar com a atual, se você desfizesse com Cmd+Z ou editasse a página, a comparação continuava mostrando o bloco como restaurado e sem o botão para restaurá-lo de novo. Agora a comparação acompanha a página como ela está: o aviso "Bloco restaurado" some e o bloco pode ser restaurado outra vez.',
    },
  ],
} satisfies ChangelogEntry;
