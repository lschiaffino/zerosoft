import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-17-0950-crm-workflow-copy-property',
  date: '2026-12-17',
  title: {
    en: 'CRM workflows: copy a property value',
    es: 'Workflows del CRM: copiar el valor de una propiedad',
    pt: 'Workflows do CRM: copiar o valor de uma propriedade',
  },
  items: [
    {
      product: 'crm',
      en: 'Workflows have a new action, Copy property value, like the one in HubSpot: it takes a property of the record in the workflow, or of its contact, company or deal, and writes it to another property. If the target is the same kind of record, the record itself changes; otherwise every associated record of that kind gets the value, for example the city of a company to all of its contacts, or the job title of a deal contact to the deal. It works with built-in and custom properties, and an empty value clears the target.',
      es: 'Los workflows tienen una acción nueva, Copiar valor de propiedad, como la de HubSpot: toma una propiedad del registro del workflow, o de su contacto, empresa o deal, y la escribe en otra propiedad. Si el destino es el mismo tipo de registro, cambia el propio registro; si no, todos sus registros asociados de ese tipo reciben el valor, por ejemplo la ciudad de una empresa a todos sus contactos, o el cargo del contacto de un deal al deal. Anda con propiedades de fábrica y propias, y un valor vacío borra el destino.',
      pt: 'Os workflows têm uma ação nova, Copiar valor de propriedade, como a do HubSpot: pega uma propriedade do registro do workflow, ou do seu contato, empresa ou negócio, e a escreve em outra propriedade. Se o destino é o mesmo tipo de registro, o próprio registro muda; se não, todos os registros associados desse tipo recebem o valor, por exemplo a cidade de uma empresa para todos os seus contatos, ou o cargo do contato de um negócio para o negócio. Funciona com propriedades padrão e personalizadas, e um valor vazio apaga o destino.',
    },
  ],
} satisfies ChangelogEntry;
