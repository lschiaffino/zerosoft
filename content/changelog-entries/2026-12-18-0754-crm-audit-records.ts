import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-18-0754-crm-audit-records',
  date: '2026-12-18',
  title: {
    en: 'CRM: the audit log records bulk edits, merges, single deletes, API changes and workflows',
    es: 'CRM: el registro de auditoría anota ediciones en masa, fusiones, borrados de a uno, cambios por la API y workflows',
    pt: 'CRM: o registro de auditoria anota edições em massa, mesclagens, exclusões avulsas, mudanças pela API e workflows',
  },
  items: [
    {
      product: 'crm',
      en: 'CRM › Audit log has a new Records tab with bulk edits (which property and how many records), merges (which record stayed and which was dropped), batches sent through the API and records enrolled at once in a workflow. Deleting a single contact, company, deal, lead or ticket now shows under Delete with its name, and creating, editing, turning on or off and deleting a workflow shows under Settings. Changes made with an API key are logged under the person who created the key and marked as through the API.',
      es: 'CRM › Registro de auditoría tiene una pestaña nueva, Registros, con las ediciones en masa (qué propiedad y cuántos registros), las fusiones (qué registro quedó y cuál se descartó), los lotes mandados por la API y los registros inscriptos de una vez en un workflow. Borrar un contacto, una empresa, un deal, un lead o un ticket suelto ahora sale en Borrar con su nombre, y crear, editar, prender o apagar y borrar un workflow sale en Ajustes. Lo que se hace con una API key queda a nombre de la persona que creó la key, marcado como por la API.',
      pt: 'CRM › Registro de auditoria tem uma aba nova, Registros, com as edições em massa (qual propriedade e quantos registros), as mesclagens (qual registro ficou e qual foi descartado), os lotes enviados pela API e os registros inscritos de uma vez num workflow. Excluir um contato, uma empresa, um negócio, um lead ou um ticket avulso agora aparece em Excluir com o nome, e criar, editar, ligar ou desligar e excluir um workflow aparece em Configurações. O que se faz com uma API key fica no nome da pessoa que criou a key, marcado como pela API.',
    },
  ],
} satisfies ChangelogEntry;
