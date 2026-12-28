import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-17-2026-crm-unique-match-key',
  date: '2026-12-17',
  title: {
    en: 'CRM: find records by a unique property when importing and in the API',
    es: 'CRM: encontrar registros por una propiedad única al importar y en la API',
    pt: 'CRM: encontrar registros por uma propriedade única na importação e na API',
  },
  items: [
    {
      product: 'crm',
      en: 'When a CSV or Excel import of contacts, companies or deals maps a unique-value property, you can pick it under "Find existing records by", as in HubSpot: each row then updates the record that has that value (an external customer ID, an ERP number), even if its email or domain changed. A Record ID column still wins, and rows without the value use the usual match. The batch endpoints of the API take "idProperty" for read, update and delete, plus an "upsert" action that updates the record with that value or creates it. An object can have up to 10 unique-value properties, the same limit as HubSpot.',
      es: 'Cuando un import de CSV o Excel de contactos, empresas o deals mapea una propiedad de valor único, se la puede elegir en "Encontrar registros existentes por", como en HubSpot: cada fila actualiza el registro que tiene ese valor (un ID de cliente externo, un número del ERP), aunque haya cambiado su email o dominio. Una columna de Record ID sigue ganando, y las filas sin el valor usan la coincidencia de siempre. Los endpoints por lote de la API aceptan "idProperty" para leer, editar y borrar, y una acción "upsert" que edita el registro con ese valor o lo crea. Un objeto puede tener hasta 10 propiedades de valor único, el mismo tope que HubSpot.',
      pt: 'Quando uma importação de CSV ou Excel de contatos, empresas ou negócios mapeia uma propriedade de valor único, é possível escolhê-la em "Encontrar registros existentes por", como no HubSpot: cada linha atualiza o registro que tem esse valor (um ID de cliente externo, um número do ERP), mesmo que o email ou o domínio tenha mudado. Uma coluna de Record ID continua vencendo, e as linhas sem o valor usam a correspondência de sempre. Os endpoints em lote da API aceitam "idProperty" para ler, editar e excluir, e uma ação "upsert" que edita o registro com esse valor ou o cria. Um objeto pode ter até 10 propriedades de valor único, o mesmo limite do HubSpot.',
    },
  ],
} satisfies ChangelogEntry;
