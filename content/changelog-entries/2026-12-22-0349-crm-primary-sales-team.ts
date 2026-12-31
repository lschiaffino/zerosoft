import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-22-0349-crm-primary-sales-team',
  date: '2026-12-22',
  title: {
    en: 'CRM: main team and additional teams',
    es: 'CRM: equipo principal y equipos extra',
    pt: 'CRM: equipe principal e equipes extras',
  },
  items: [
    {
      product: 'crm',
      en: 'Someone in more than one sales team now has a main team, like in HubSpot. By default it is the oldest of their teams; an admin can pick another in CRM settings › Access, under Main team. The other teams are additional: they still give access to those records, but team reports, the dashboard team filter and the forecast, count the person only in their main team, so nobody is counted twice.',
      es: 'Quien está en más de un equipo de venta ahora tiene un equipo principal, como en HubSpot. Por defecto es el más viejo de sus equipos; un admin puede elegir otro en Ajustes del CRM › Acceso, en Equipo principal. Los demás equipos son extra: le siguen dando acceso a esos registros, pero los reportes por equipo, el filtro por equipo de los dashboards y el forecast, cuentan a la persona solo en su equipo principal, así nadie se cuenta dos veces.',
      pt: 'Quem está em mais de uma equipe de vendas agora tem uma equipe principal, como no HubSpot. Por padrão é a mais antiga das suas equipes; um admin pode escolher outra em Configurações do CRM › Acesso, em Equipe principal. As demais equipes são extras: continuam dando acesso a esses registros, mas os relatórios por equipe, o filtro por equipe dos dashboards e o forecast, contam a pessoa só na sua equipe principal, assim ninguém é contado duas vezes.',
    },
  ],
} satisfies ChangelogEntry;
