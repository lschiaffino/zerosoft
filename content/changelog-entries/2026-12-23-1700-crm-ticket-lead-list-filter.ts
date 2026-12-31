import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-23-1700-crm-ticket-lead-list-filter',
  date: '2026-12-23',
  title: {
    en: 'CRM: filter tickets and leads by list',
    es: 'CRM: filtrar tickets y leads por lista',
    pt: 'CRM: filtrar tickets e leads por lista',
  },
  items: [
    {
      product: 'crm',
      en: 'The Tickets and Leads indexes have a Member of list filter, as in HubSpot: pick one of your static lists of that object and the table, the board and Export view show only its members. The filter stays in the address, so a reload or a shared link keeps it, and saved ticket views remember it.',
      es: 'Los índices de Tickets y de Leads tienen el filtro Miembro de la lista, como en HubSpot: elegís una de tus listas estáticas de ese objeto y la tabla, el tablero y Exportar la vista muestran solo sus miembros. El filtro queda en la dirección, así que recargar o compartir el link lo mantiene, y las vistas guardadas de tickets lo recuerdan.',
      pt: 'Os índices de Tickets e de Leads têm o filtro Membro da lista, como no HubSpot: escolha uma das suas listas estáticas desse objeto e a tabela, o quadro e Exportar a visualização mostram só os membros dela. O filtro fica no endereço, então recarregar ou compartilhar o link o mantém, e as visualizações salvas de tickets o lembram.',
    },
  ],
} satisfies ChangelogEntry;
