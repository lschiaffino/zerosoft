import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-30-lines-admin',
  date: '2026-11-30',
  title: {
    en: 'Lines admins who are not workspace admins',
    es: 'Admins de Lines que no son admins del workspace',
    pt: 'Admins do Lines que não são admins do workspace',
  },
  items: [
    {
      product: 'groups',
      en: 'In Settings › Members and permissions, an admin can give a member "Administers Lines". That person adds and manages the lines they can see, and changes ticket rules and SLA, chat and ticket fields, and the Slack, Freshdesk and Zoho Desk integrations. They still can\'t change who sees what, teams, assignment rules, HubSpot, webhooks, internal contacts, the extra SLA emails or the answering agent, can\'t share someone else\'s line, and don\'t see more chats than before. Everything they change goes in the audit log.',
      es: 'En Ajustes › Miembros y permisos, un admin le puede dar a un member "Administra Lines". Esa persona agrega y administra las líneas que ve, y cambia las reglas de tickets y el SLA, los campos de chats y tickets y las integraciones con Slack, Freshdesk y Zoho Desk. Sigue sin poder cambiar quién ve qué, los equipos, las reglas de asignación, HubSpot, los webhooks, los contactos internos, los emails extra del SLA ni el agente que contesta, no comparte líneas de otras personas y no ve más chats que antes. Todo lo que cambia queda en el registro.',
      pt: 'Em Ajustes › Membros e permissões, um admin pode dar a um member "Administra o Lines". Essa pessoa adiciona e administra as linhas que vê, e muda as regras de tickets e o SLA, os campos de chats e tickets e as integrações com Slack, Freshdesk e Zoho Desk. Continua sem poder mudar quem vê o quê, as equipes, as regras de atribuição, HubSpot, os webhooks, os contatos internos, os emails extras do SLA nem o agente que responde, não compartilha linhas de outras pessoas e não vê mais chats que antes. Tudo o que muda fica no registro.',
    },
  ],
} satisfies ChangelogEntry;
