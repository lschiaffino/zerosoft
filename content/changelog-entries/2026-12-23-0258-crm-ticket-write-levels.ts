import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-23-0258-crm-ticket-write-levels',
  date: '2026-12-23',
  title: {
    en: 'CRM: who edits and deletes tickets',
    es: 'CRM: quién edita y borra tickets',
    pt: 'CRM: quem edita e exclui tickets',
  },
  items: [
    {
      product: 'crm',
      en: 'The edit and delete levels in CRM settings › Access now cover tickets too, as they already did for contacts, companies, deals and leads. A member who can see a ticket but not edit it gets the record page and the preview read-only, with the stage path locked and no way to add a contact, company or deal; moving it on the board says why it stayed. Without permission to delete, Delete leaves the ticket menu.',
      es: 'Los niveles de editar y borrar de Ajustes del CRM › Acceso ahora también valen para tickets, como ya pasaba con contactos, empresas, deals y leads. Un member que ve un ticket pero no lo puede editar lo abre de solo lectura en la ficha y en la vista previa, con el camino de etapas bloqueado y sin poder sumarle un contacto, una empresa o un deal; si lo mueve en el tablero, un aviso dice por qué quedó donde estaba. Sin permiso para borrar, Borrar sale del menú del ticket.',
      pt: 'Os níveis de editar e excluir de Configurações do CRM › Acesso agora também valem para tickets, como já acontecia com contatos, empresas, negócios e leads. Um member que vê um ticket mas não pode editá-lo abre a página e a pré-visualização somente leitura, com o caminho de etapas bloqueado e sem poder adicionar um contato, uma empresa ou um negócio; se movê-lo no quadro, um aviso diz por que ficou onde estava. Sem permissão para excluir, Excluir sai do menu do ticket.',
    },
  ],
} satisfies ChangelogEntry;
