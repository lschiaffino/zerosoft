import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-28-2043-crm-dashboard-share-people',
  date: '2026-11-28',
  title: {
    en: 'CRM: share a dashboard with specific people',
    es: 'CRM: compartir un dashboard con personas puntuales',
    pt: 'CRM: compartilhar um dashboard com pessoas específicas',
  },
  items: [
    {
      product: 'crm',
      en: 'In Manage access, a dashboard can now be shared with specific people and sales teams, each with Can view or Can view and edit. Everyone else in the workspace does not see it, and each person still sees only the records and fields they have access to.',
      es: 'En Gestionar acceso, un dashboard ahora se puede compartir con personas y equipos de ventas puntuales, cada uno con Puede ver o Puede ver y editar. El resto del workspace no lo ve, y cada persona sigue viendo solo los registros y campos a los que tiene acceso.',
      pt: 'Em Gerenciar acesso, um dashboard agora pode ser compartilhado com pessoas e equipes de vendas específicas, cada uma com Pode ver ou Pode ver e editar. O resto do workspace não o vê, e cada pessoa continua vendo só os registros e campos aos quais tem acesso.',
    },
  ],
} satisfies ChangelogEntry;
