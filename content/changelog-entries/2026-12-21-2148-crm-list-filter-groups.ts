import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-21-2148-crm-list-filter-groups',
  date: '2026-12-21',
  title: {
    en: 'CRM: filter groups inside dynamic lists',
    es: 'CRM: grupos de filtros dentro de las listas dinámicas',
    pt: 'CRM: grupos de filtros dentro das listas dinâmicas',
  },
  items: [
    {
      product: 'crm',
      en: 'Dynamic lists of contacts, companies and deals can now nest filter groups, like the filter groups of HubSpot segments. Add a filter group under the list filters and choose whether its filters must all match (AND) or any of them (OR); the group counts as one more item of the list, joined with the rest by AND or OR. For example: email contains your domain and (lifecycle is customer or name contains VIP). The list summary shows each group in parentheses.',
      es: 'Las listas dinámicas de contactos, empresas y deals ahora pueden tener grupos de filtros anidados, como los grupos de filtros de los segmentos de HubSpot. Agregás un grupo debajo de los filtros de la lista y elegís si sus filtros se cumplen todos (Y) o alguno (O); el grupo cuenta como un ítem más de la lista, unido al resto con Y u O. Por ejemplo: el email contiene tu dominio y (el lifecycle es cliente o el nombre contiene VIP). El resumen de la lista muestra cada grupo entre paréntesis.',
      pt: 'As listas dinâmicas de contatos, empresas e negócios agora podem ter grupos de filtros aninhados, como os grupos de filtros dos segmentos do HubSpot. Você adiciona um grupo abaixo dos filtros da lista e escolhe se seus filtros devem ser todos atendidos (E) ou qualquer um (OU); o grupo conta como mais um item da lista, unido ao resto com E ou OU. Por exemplo: o email contém seu domínio e (o lifecycle é cliente ou o nome contém VIP). O resumo da lista mostra cada grupo entre parênteses.',
    },
  ],
} satisfies ChangelogEntry;
