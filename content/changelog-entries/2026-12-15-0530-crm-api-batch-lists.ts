import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-15-0530-crm-api-batch-lists',
  date: '2026-12-15',
  title: {
    en: 'CRM API: batch endpoints, lists, properties and owners',
    es: 'API del CRM: endpoints por lote, listas, propiedades y owners',
    pt: 'API do CRM: endpoints em lote, listas, propriedades e owners',
  },
  items: [
    {
      product: 'crm',
      en: 'Contacts, companies, deals and leads take up to 100 creates, reads, updates or deletes in one call (POST /api/v1/crm/contacts/batch and the same for the others), with the same rules as one call each. The batch counts as one request for the rate limit and returns a result per input, so one failure does not stop the rest. New endpoints list property definitions (built-in and custom, with type, options and whether the key can write them), the people who can own a record, and contact lists, which can also be created, renamed, deleted and filled. Useful to move scripts and syncs written for HubSpot.',
      es: 'Contactos, empresas, deals y leads aceptan hasta 100 altas, lecturas, ediciones o borrados en una llamada (POST /api/v1/crm/contacts/batch y lo mismo para los demás), con las mismas reglas que una llamada por registro. El lote cuenta como un solo pedido para el límite por minuto y devuelve un resultado por entrada, así un error no frena al resto. Endpoints nuevos listan las definiciones de propiedades (de fábrica y propias, con tipo, opciones y si la key las puede escribir), las personas que pueden ser owner de un registro y las listas de contactos, que también se pueden crear, renombrar, borrar y llenar. Sirve para pasar scripts y sincronizaciones escritos para HubSpot.',
      pt: 'Contatos, empresas, negócios e leads aceitam até 100 criações, leituras, edições ou exclusões em uma chamada (POST /api/v1/crm/contacts/batch e o mesmo para os outros), com as mesmas regras de uma chamada por registro. O lote conta como uma só requisição para o limite por minuto e retorna um resultado por entrada, então um erro não para o resto. Novos endpoints listam as definições de propriedades (padrão e próprias, com tipo, opções e se a key pode escrevê-las), as pessoas que podem ser owner de um registro e as listas de contatos, que também podem ser criadas, renomeadas, excluídas e preenchidas. Serve para migrar scripts e sincronizações escritos para o HubSpot.',
    },
  ],
} satisfies ChangelogEntry;
