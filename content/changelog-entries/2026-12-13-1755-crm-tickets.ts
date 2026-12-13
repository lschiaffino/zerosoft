import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-13-1755-crm-tickets',
  date: '2026-12-13',
  title: {
    en: 'CRM: tickets with their own pipeline',
    es: 'CRM: tickets con su propio pipeline',
    pt: 'CRM: tickets com pipeline próprio',
  },
  items: [
    {
      product: 'crm',
      en: 'The CRM has tickets, like HubSpot: a customer request with a name, description, priority, source, owner and its contact, company and deal. Tickets move through their own pipeline (New, Waiting on contact, Waiting on us, Closed), which admins edit in CRM settings › Sales; a closed stage records the close date. Open them from CRM › Tickets as a table or a board, preview them from the list, and log notes, tasks and calls on each ticket. Contacts, companies and deals show their tickets in the Related column. Tickets follow the same record visibility, teams and field permissions as the rest of the CRM, and show up in ⌘K.',
      es: 'El CRM tiene tickets, como HubSpot: un pedido de un cliente con nombre, descripción, prioridad, fuente, owner y su contacto, empresa y deal. Los tickets avanzan por su propio pipeline (Nuevo, Esperando al contacto, Esperando a nosotros, Cerrado), que los admins editan en Ajustes del CRM › Ventas; una etapa cerrada guarda la fecha de cierre. Se abren desde CRM › Tickets en tabla o tablero, con vista previa desde la lista, y cada ticket tiene sus notas, tareas y llamadas. Contactos, empresas y deals muestran sus tickets en la columna Relacionados. Los tickets siguen la misma visibilidad, equipos y permisos por campo que el resto del CRM, y aparecen en ⌘K.',
      pt: 'O CRM tem tickets, como o HubSpot: um pedido de cliente com nome, descrição, prioridade, origem, responsável e seu contato, empresa e negócio. Os tickets avançam por um pipeline próprio (Novo, Aguardando o contato, Aguardando a gente, Fechado), que os admins editam em Configurações do CRM › Vendas; uma etapa fechada registra a data de fechamento. Abra em CRM › Tickets como tabela ou quadro, com pré-visualização na lista, e registre notas, tarefas e ligações em cada ticket. Contatos, empresas e negócios mostram seus tickets na coluna Relacionados. Os tickets seguem a mesma visibilidade, equipes e permissões por campo do resto do CRM, e aparecem no ⌘K.',
    },
  ],
} satisfies ChangelogEntry;
