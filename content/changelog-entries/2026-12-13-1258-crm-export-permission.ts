import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-13-1258-crm-export-permission',
  date: '2026-12-13',
  title: {
    en: 'CRM: let people who are not admins export',
    es: 'CRM: que exporten personas que no son admins',
    pt: 'CRM: deixar exportar quem não é admin',
  },
  items: [
    {
      product: 'crm',
      en: 'Settings › Members has a new permission, Can export from the CRM. A member who has it gets Export view on the contacts, companies, deals and meetings lists, export on the records picked in a table, and the export panel in CRM settings, in CSV, Excel or JSON. Only what they can already see comes out: their records and the properties their field permissions show. Owners and admins export as before.',
      es: 'Ajustes › Miembros tiene un permiso nuevo, Puede exportar del CRM. Un member que lo tiene ve Exportar vista en los listados de contactos, empresas, deals y reuniones, exportar en los registros elegidos de una tabla y el panel de exportar de los ajustes del CRM, en CSV, Excel o JSON. Solo sale lo que ya ve: sus registros y las propiedades que le muestran sus permisos por campo. Owners y admins exportan como antes.',
      pt: 'Configurações › Membros tem uma permissão nova, Pode exportar do CRM. Um member que a tem vê Exportar visualização nas listas de contatos, empresas, negócios e reuniões, exportar nos registros escolhidos numa tabela e o painel de exportar das configurações do CRM, em CSV, Excel ou JSON. Só sai o que a pessoa já vê: os registros dela e as propriedades que as permissões por campo mostram. Owners e admins exportam como antes.',
    },
  ],
} satisfies ChangelogEntry;
