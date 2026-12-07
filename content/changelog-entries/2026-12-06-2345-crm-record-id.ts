import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-06-crm-record-id',
  date: '2026-12-06',
  title: {
    en: 'CRM: Record ID on records, in tables and in CSV imports',
    es: 'CRM: Record ID en los registros, las tablas y el import CSV',
    pt: 'CRM: Record ID nos registros, nas tabelas e na importação CSV',
  },
  items: [
    {
      product: 'crm',
      en: 'Contacts, companies and deals show their Record ID in the properties of the record, and Edit columns can add it to the tables. In a CSV import, map a column to Record ID (this CRM) and each row updates that record, even when the file changes its email or domain; a cell left empty never clears a value. Rows with an ID that is not found are listed with the other errors. The Record ID column of a HubSpot or other CRM export is not mapped on its own.',
      es: 'Contactos, empresas y deals muestran su Record ID en las propiedades del registro, y Editar columnas lo suma a las tablas. En un import CSV, mapeá una columna a Record ID (de este CRM) y cada fila actualiza ese registro, aunque el archivo le cambie el email o el dominio; una celda vacía nunca borra un valor. Las filas con un ID que no se encuentra aparecen con los demás errores. La columna Record ID del export de HubSpot u otro CRM no se mapea sola.',
      pt: 'Contatos, empresas e negócios mostram o Record ID nas propriedades do registro, e Editar colunas o adiciona às tabelas. Numa importação CSV, mapeie uma coluna para Record ID (deste CRM) e cada linha atualiza esse registro, mesmo quando o arquivo muda o email ou o domínio; uma célula vazia nunca apaga um valor. Linhas com um ID que não é encontrado aparecem com os outros erros. A coluna Record ID do export do HubSpot ou de outro CRM não é mapeada sozinha.',
    },
  ],
} satisfies ChangelogEntry;
