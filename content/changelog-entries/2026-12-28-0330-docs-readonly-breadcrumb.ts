import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-0330-docs-readonly-breadcrumb',
  date: '2026-12-28',
  title: {
    en: 'Docs: the breadcrumb block shows up for people who can only read',
    es: 'Docs: el bloque breadcrumb se ve también para quien solo puede leer',
    pt: 'Docs: o bloco breadcrumb aparece também para quem só pode ler',
  },
  items: [
    {
      product: 'docs',
      en: 'A breadcrumb block showed the path of the page while editing, but people with read-only access saw nothing in its place. Now they see the same path, with links to the parent pages they can open. Pages they have no access to are left out.',
      es: 'Un bloque breadcrumb mostraba la ruta de la página al editar, pero quien tenía acceso de solo lectura no veía nada en su lugar. Ahora ve la misma ruta, con links a las páginas madre que puede abrir. Las páginas a las que no tiene acceso no aparecen.',
      pt: 'Um bloco breadcrumb mostrava o caminho da página ao editar, mas quem tinha acesso só de leitura não via nada no lugar. Agora vê o mesmo caminho, com links para as páginas mãe que pode abrir. As páginas às quais não tem acesso ficam de fora.',
    },
  ],
} satisfies ChangelogEntry;
