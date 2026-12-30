import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-30-1440-docs-restore-block',
  date: '2026-12-30',
  title: {
    en: 'Docs: bring back a single block from an old version',
    es: 'Docs: traé de vuelta un solo bloque de una versión vieja',
    pt: 'Docs: traga de volta um único bloco de uma versão antiga',
  },
  items: [
    {
      product: 'docs',
      en: 'In Version history, open a version and choose Compare with now. Each block that was removed or changed since then has Restore block: it comes back in its place, and the rest of the page stays as it is now. Undo (⌘Z or Ctrl+Z) takes it back.',
      es: 'En Historial de versiones, abrí una versión y elegí Comparar con la actual. Cada bloque que se quitó o cambió desde entonces tiene Restaurar bloque: vuelve a su lugar y el resto de la página queda como está ahora. Deshacer (⌘Z o Ctrl+Z) lo vuelve atrás.',
      pt: 'No Histórico de versões, abra uma versão e escolha Comparar com a atual. Cada bloco removido ou alterado desde então tem Restaurar bloco: ele volta ao seu lugar e o resto da página fica como está agora. Desfazer (⌘Z ou Ctrl+Z) volta atrás.',
    },
  ],
} satisfies ChangelogEntry;
