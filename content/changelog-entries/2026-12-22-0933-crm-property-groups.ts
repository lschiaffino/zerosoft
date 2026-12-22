import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-22-0933-crm-property-groups',
  date: '2026-12-22',
  title: {
    en: 'CRM: manage property groups in one place',
    es: 'CRM: los grupos de propiedades, en un solo lugar',
    pt: 'CRM: grupos de propriedades em um só lugar',
  },
  items: [
    {
      product: 'crm',
      en: 'CRM settings › Data has a Property groups section for admins, like in HubSpot. Pick an object and rename a group (every property in it follows; a name another group already has merges the two), move it up or down to change the order of its card on the record, or delete it, moving its properties to another group or to none. Properties and their values are kept, and each change shows in the CRM audit log.',
      es: 'Ajustes del CRM › Datos tiene una sección de Grupos de propiedades para admins, como en HubSpot. Elegí un objeto y renombrá un grupo (todas sus propiedades lo siguen; un nombre que ya tiene otro grupo los junta), subilo o bajalo para cambiar el orden de su tarjeta en la ficha, o borralo pasando sus propiedades a otro grupo o a ninguno. Las propiedades y sus valores se conservan, y cada cambio queda en el registro de auditoría del CRM.',
      pt: 'Configurações do CRM › Dados tem uma seção de Grupos de propriedades para admins, como no HubSpot. Escolha um objeto e renomeie um grupo (todas as suas propriedades acompanham; um nome que outro grupo já tem junta os dois), suba ou desça para mudar a ordem do seu cartão no registro, ou exclua passando suas propriedades para outro grupo ou para nenhum. As propriedades e seus valores são mantidos, e cada mudança fica no registro de auditoria do CRM.',
    },
  ],
} satisfies ChangelogEntry;
