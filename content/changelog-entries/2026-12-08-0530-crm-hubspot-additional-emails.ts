import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-08-crm-hubspot-additional-emails',
  date: '2026-12-08',
  title: {
    en: 'CRM: additional emails in the HubSpot sync',
    es: 'CRM: emails adicionales en el sync con HubSpot',
    pt: 'CRM: e-mails adicionais na sincronização com o HubSpot',
  },
  items: [
    {
      product: 'crm',
      en: 'The two-way HubSpot sync now carries a contact\'s additional emails (`hs_additional_emails`). They come in when a contact is linked and every time they change in HubSpot; an email that already belongs to another contact here is left out instead of moving it. Changes made here go back to HubSpot when the account lets that property be written; when HubSpot has it as read-only, the rest of the contact is still sent and the sync notes the skipped field. If both sides changed the list, it shows up in conflicts like any other field.',
      es: 'El sync de dos vías con HubSpot ahora lleva los emails adicionales de un contacto (`hs_additional_emails`). Entran al vincular un contacto y cada vez que cambian en HubSpot; un email que acá ya es de otro contacto queda afuera en lugar de pasarlo. Los cambios hechos acá vuelven a HubSpot cuando la cuenta deja escribir esa propiedad; si HubSpot la tiene de solo lectura, el resto del contacto se manda igual y el sync anota el campo salteado. Si la lista cambió de los dos lados, aparece en conflictos como cualquier otro campo.',
      pt: 'A sincronização de duas vias com o HubSpot agora leva os e-mails adicionais de um contato (`hs_additional_emails`). Eles entram ao vincular um contato e sempre que mudam no HubSpot; um e-mail que aqui já é de outro contato fica de fora em vez de ser movido. As mudanças feitas aqui voltam ao HubSpot quando a conta deixa escrever essa propriedade; se o HubSpot a tem como somente leitura, o resto do contato é enviado mesmo assim e a sincronização anota o campo pulado. Se a lista mudou dos dois lados, ela aparece nos conflitos como qualquer outro campo.',
    },
  ],
} satisfies ChangelogEntry;
