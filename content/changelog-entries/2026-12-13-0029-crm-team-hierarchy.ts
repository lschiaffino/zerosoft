import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-13-0029-crm-team-hierarchy',
  date: '2026-12-13',
  title: {
    en: 'CRM: teams inside teams',
    es: 'CRM: equipos dentro de equipos',
    pt: 'CRM: equipes dentro de equipes',
  },
  items: [
    {
      product: 'crm',
      en: 'Teams can now go inside other teams, up to five levels, like Sales › North › North SMB. Pick the parent in Settings › Teams or in CRM settings › Access. When members see their team’s records, people on a parent team also see the records of every sub-team below it, everywhere: lists, search, exports, reports, dashboards, the API and the MCP server. A sub-team never sees the parent team’s records or a sibling team’s. A field restricted for a team is also restricted for its sub-teams, and filtering a dashboard by team includes its sub-teams.',
      es: 'Ahora un equipo puede ir dentro de otro, hasta cinco niveles, como Ventas › Norte › Norte Pymes. El padre se elige en Ajustes › Equipos o en Ajustes del CRM › Acceso. Cuando los members ven los registros de su equipo, los del equipo padre ven también los de todos los subequipos que tiene debajo, en todos lados: listas, búsqueda, exports, reportes, dashboards, la API y el servidor MCP. Un subequipo nunca ve los registros del equipo padre ni los de un equipo hermano. Un campo restringido para un equipo queda restringido también para sus subequipos, y filtrar un dashboard por equipo incluye a sus subequipos.',
      pt: 'Agora uma equipe pode ficar dentro de outra, até cinco níveis, como Vendas › Norte › Norte PMEs. A equipe pai é escolhida em Configurações › Equipes ou em Configurações do CRM › Acesso. Quando os members veem os registros da sua equipe, quem está na equipe pai também vê os de todas as subequipes abaixo dela, em todo lugar: listas, busca, exportações, relatórios, dashboards, a API e o servidor MCP. Uma subequipe nunca vê os registros da equipe pai nem os de uma equipe irmã. Um campo restrito para uma equipe fica restrito também para as subequipes, e filtrar um dashboard por equipe inclui as subequipes.',
    },
  ],
} satisfies ChangelogEntry;
