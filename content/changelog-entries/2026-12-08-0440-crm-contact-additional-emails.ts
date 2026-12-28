import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-08-crm-contact-additional-emails',
  date: '2026-12-08',
  title: {
    en: 'CRM: more than one email on a contact',
    es: 'CRM: más de un email en un contacto',
    pt: 'CRM: mais de um e-mail em um contato',
  },
  items: [
    {
      product: 'crm',
      en: 'A contact can now have additional emails besides the primary one, like in HubSpot. On the record page and in the side preview, the Email property shows the primary email and "+N": from there you add an email, remove one or make one the primary. An additional email counts as the contact\'s identity: creating or importing a contact with it warns or updates that contact instead of making a duplicate. CRM search, association search, Gmail and Outlook sync, the Gmail extension, Inbox and Calls find the contact by any of its emails. Merging two contacts keeps the merged contact\'s email as an additional one. The API accepts `additionalEmails` when creating or editing a contact and returns `additional_emails`.',
      es: 'Un contacto ahora puede tener emails adicionales además del principal, como en HubSpot. En la ficha y en la vista previa lateral, la propiedad Email muestra el principal y "+N": desde ahí se agrega un email, se quita uno o se pasa uno a principal. Un email adicional cuenta como identidad del contacto: crear o importar un contacto con ese email avisa o actualiza ese contacto en lugar de duplicarlo. La búsqueda del CRM, la búsqueda de asociaciones, el sync de Gmail y Outlook, la extensión de Gmail, Inbox y Calls encuentran al contacto por cualquiera de sus emails. Al fusionar dos contactos, el email del que se fusiona queda como adicional. La API acepta `additionalEmails` al crear o editar un contacto y devuelve `additional_emails`.',
      pt: 'Um contato agora pode ter e-mails adicionais além do principal, como no HubSpot. Na página do registro e na prévia lateral, a propriedade E-mail mostra o principal e "+N": dali você adiciona um e-mail, remove um ou torna um deles o principal. Um e-mail adicional conta como identidade do contato: criar ou importar um contato com esse e-mail avisa ou atualiza esse contato em vez de duplicá-lo. A busca do CRM, a busca de associações, a sincronização do Gmail e do Outlook, a extensão do Gmail, o Inbox e o Calls encontram o contato por qualquer um dos seus e-mails. Ao mesclar dois contatos, o e-mail do contato mesclado fica como adicional. A API aceita `additionalEmails` ao criar ou editar um contato e devolve `additional_emails`.',
    },
  ],
} satisfies ChangelogEntry;
