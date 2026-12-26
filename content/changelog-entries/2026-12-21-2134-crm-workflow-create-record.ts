import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-21-2134-crm-workflow-create-record',
  date: '2026-12-21',
  title: {
    en: 'CRM: workflows can create contacts, companies, leads and custom object records',
    es: 'CRM: los workflows pueden crear contactos, empresas, leads y registros de objetos propios',
    pt: 'CRM: os workflows podem criar contatos, empresas, leads e registros de objetos personalizados',
  },
  items: [
    {
      product: 'crm',
      en: 'Workflows have a new action, Create a record, like Create record in HubSpot. Pick a contact (email and name), a company (name and domain), a lead or a record of one of your custom objects, and fill it with the record properties. The new record is linked to the enrolled record and gets its owner: a company created for a contact is associated with that contact, and a lead goes to the first open lead stage with the contact and company of the record. If another contact already has the email, nothing is created and the action log says so.',
      es: 'Los workflows tienen una acción nueva, Crear un registro, como Crear registro de HubSpot. Elegís un contacto (email y nombre), una empresa (nombre y dominio), un lead o un registro de uno de tus objetos propios, y lo completás con las propiedades del registro. El registro nuevo queda asociado al registro inscripto y toma su owner: una empresa creada para un contacto queda asociada a ese contacto, y un lead va a la primera etapa abierta con el contacto y la empresa del registro. Si otro contacto ya tiene ese email, no se crea nada y el registro por acción lo dice.',
      pt: 'Os workflows têm uma ação nova, Criar um registro, como Criar registro do HubSpot. Você escolhe um contato (email e nome), uma empresa (nome e domínio), um lead ou um registro de um dos seus objetos personalizados, e o preenche com as propriedades do registro. O registro novo fica associado ao registro inscrito e recebe seu responsável: uma empresa criada para um contato fica associada a esse contato, e um lead vai para a primeira etapa aberta com o contato e a empresa do registro. Se outro contato já tem esse email, nada é criado e o registro por ação mostra isso.',
    },
  ],
} satisfies ChangelogEntry;
