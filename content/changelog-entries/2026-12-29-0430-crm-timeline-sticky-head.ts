import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-29-crm-timeline-sticky-head',
  date: '2026-12-29',
  title: {
    en: 'CRM: the activity tabs stay in view while you scroll a record',
    es: 'CRM: las pestañas de actividad quedan a la vista mientras bajás por una ficha',
    pt: 'CRM: as abas de atividade ficam à vista enquanto você rola um registro',
  },
  items: [
    {
      product: 'crm',
      en: 'On a contact, company, deal, ticket, lead or custom record with a long history, the activity tabs (Notes, Emails, Calls, Tasks, Meetings) and the bar with search, filters and Create now stay at the top of the middle column as you scroll. You can switch tabs, search or log something new without going back up. On narrow screens they still scroll with the page, so they do not cover the timeline.',
      es: 'En un contacto, empresa, deal, ticket, lead o registro propio con mucho historial, las pestañas de actividad (Notas, Emails, Llamadas, Tareas, Reuniones) y la barra con búsqueda, filtros y Crear ahora quedan arriba de la columna del medio mientras bajás. Podés cambiar de pestaña, buscar o registrar algo nuevo sin volver arriba. En pantallas angostas siguen con la página, así no tapan el timeline.',
      pt: 'Em um contato, empresa, negócio, ticket, lead ou registro próprio com muito histórico, as abas de atividade (Notas, Emails, Chamadas, Tarefas, Reuniões) e a barra com busca, filtros e Criar agora ficam no topo da coluna do meio enquanto você rola. Dá para trocar de aba, buscar ou registrar algo novo sem voltar para cima. Em telas estreitas elas continuam rolando com a página, para não cobrir o timeline.',
    },
  ],
} satisfies ChangelogEntry;
