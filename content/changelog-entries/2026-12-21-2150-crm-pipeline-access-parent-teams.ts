import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-21-2150-crm-pipeline-access-parent-teams',
  date: '2026-12-21',
  title: {
    en: 'CRM: parent teams see pipelines limited to their sub-teams',
    es: 'CRM: los equipos padre ven los pipelines limitados a sus subequipos',
    pt: 'CRM: as equipes pai veem os pipelines limitados às suas subequipes',
  },
  items: [
    {
      product: 'crm',
      en: 'When a deal pipeline is limited to a sales team, the teams above that team in the hierarchy now see it too, like in HubSpot: a manager on the Sales team sees the pipeline of the North sub-team and its deals on the board, lists, reports, search and the API. It never goes down or sideways: a sub-team of North or a sibling team still does not see it.',
      es: 'Cuando un pipeline de deals está limitado a un equipo de venta, los equipos que están arriba de ese equipo en la jerarquía ahora también lo ven, como en HubSpot: alguien del equipo Ventas ve el pipeline del subequipo Norte y sus deals en el board, las listas, los reportes, la búsqueda y la API. Nunca baja ni va de costado: un subequipo de Norte o un equipo hermano siguen sin verlo.',
      pt: 'Quando um pipeline de negócios está limitado a uma equipe de vendas, as equipes acima dessa equipe na hierarquia agora também o veem, como no HubSpot: alguém da equipe Vendas vê o pipeline da subequipe Norte e seus negócios no board, nas listas, nos relatórios, na busca e na API. Nunca desce nem vai para o lado: uma subequipe de Norte ou uma equipe irmã continuam sem vê-lo.',
    },
  ],
} satisfies ChangelogEntry;
