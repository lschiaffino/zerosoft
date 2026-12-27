import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-21-2139-crm-workflow-path-and-or',
  date: '2026-12-21',
  title: {
    en: 'CRM: several AND or OR conditions inside one workflow branch',
    es: 'CRM: varias condiciones con Y u O dentro de una rama de workflow',
    pt: 'CRM: várias condições com E ou OU dentro de um ramo de workflow',
  },
  items: [
    {
      product: 'crm',
      en: 'In a workflow branch of the type Several branches (each with its own property), each branch can now add more conditions, up to 10, like the AND/OR filter branch in HubSpot. Each condition looks at its own property of the record or its contact, company or deal, and you choose whether all of them must match (AND) or any of them (OR). For example, contacts from one city whose company is in one industry go one way, and contacts who are CEOs or whose deal is above an amount go another.',
      es: 'En una rama de workflow del tipo Varias ramas (cada una con su propiedad), cada rama ahora puede sumar más condiciones, hasta 10, como la rama de filtro Y/O de HubSpot. Cada condición mira su propia propiedad del registro o de su contacto, empresa o deal, y elegís si se tienen que cumplir todas (Y) o alguna (O). Por ejemplo, los contactos de una ciudad cuya empresa es de un rubro van por un lado, y los que son CEO o tienen un deal por encima de un monto van por otro.',
      pt: 'Em um ramo de workflow do tipo Vários ramos (cada um com sua propriedade), cada ramo agora pode somar mais condições, até 10, como o ramo de filtro E/OU do HubSpot. Cada condição olha sua própria propriedade do registro ou do seu contato, empresa ou negócio, e você escolhe se todas devem ser atendidas (E) ou qualquer uma (OU). Por exemplo, os contatos de uma cidade cuja empresa é de um setor vão por um caminho, e os que são CEO ou têm um negócio acima de um valor vão por outro.',
    },
  ],
} satisfies ChangelogEntry;
