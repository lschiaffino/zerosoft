import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-23-0832-crm-bulk-list-sequence-view',
  date: '2026-12-23',
  title: {
    en: 'CRM: add the whole view to a list or a sequence',
    es: 'CRM: sumar toda la vista a una lista o a una secuencia',
    pt: 'CRM: adicionar toda a visualização a uma lista ou sequência',
  },
  items: [
    {
      product: 'crm',
      en: 'After Select all in this view, Add to list and Enroll in sequence now act on every record that matches the view, not only the rows on the page, like the other bulk actions. The server works out the view again for you, so only records you can see are added. A sequence takes up to 500 contacts at a time.',
      es: 'Después de Elegir todos los de esta vista, Agregar a lista e Inscribir en secuencia ahora actúan sobre todos los registros que coinciden con la vista, no solo sobre las filas de la página, como las demás acciones masivas. El server vuelve a armar la vista con tus permisos, así que solo se suman los registros que ves. Una secuencia toma hasta 500 contactos a la vez.',
      pt: 'Depois de Selecionar todos desta visualização, Adicionar à lista e Inscrever em sequência agora agem sobre todos os registros que coincidem com a visualização, não só nas linhas da página, como as outras ações em massa. O servidor monta a visualização de novo com as suas permissões, então só entram os registros que você vê. Uma sequência aceita até 500 contatos por vez.',
    },
  ],
} satisfies ChangelogEntry;
