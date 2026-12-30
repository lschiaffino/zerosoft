import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-30-1505-docs-trash-confirm-one',
  date: '2026-12-30',
  title: {
    en: 'Docs: Delete forever in the trash names the page before deleting it',
    es: 'Docs: Eliminar para siempre en la papelera nombra la página antes de borrarla',
    pt: 'Docs: Excluir para sempre na lixeira mostra o nome da página antes de excluir',
  },
  items: [
    {
      product: 'docs',
      en: 'Deleting a single page forever from the trash now asks in the app’s own dialog, with the page’s title, and says its subpages, versions and comments go too. Esc or Cancel keeps it.',
      es: 'Eliminar para siempre una sola página de la papelera ahora pregunta en el diálogo de la app, con el título de la página, y avisa que también se van sus subpáginas, versiones y comentarios. Esc o Cancelar la dejan.',
      pt: 'Excluir para sempre uma única página da lixeira agora pergunta no diálogo do próprio app, com o título da página, e avisa que as subpáginas, versões e comentários também vão. Esc ou Cancelar a mantêm.',
    },
  ],
} satisfies ChangelogEntry;
