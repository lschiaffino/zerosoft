import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-18-0115-crm-property-archive',
  date: '2026-12-18',
  title: {
    en: 'CRM: search, filter, export and archive properties',
    es: 'CRM: buscar, filtrar, exportar y archivar propiedades',
    pt: 'CRM: buscar, filtrar, exportar e arquivar propriedades',
  },
  items: [
    {
      product: 'crm',
      en: 'The custom property list in Settings › Data works like the HubSpot properties page. Search by label, internal name, group or description, filter by object, type and group, and export what you see to CSV. Owners and admins see how many records use each property, and properties are now archived instead of deleted: they leave records, tables, filters and forms, their values are kept, and Archived properties restores them with their field permissions and conditional logic, or deletes them for good. Custom objects get the same list on their settings page.',
      es: 'La lista de propiedades propias de Ajustes › Datos funciona como la página de propiedades de HubSpot. Se busca por etiqueta, nombre interno, grupo o descripción, se filtra por objeto, tipo y grupo, y lo que se ve se exporta a CSV. El dueño y los admins ven en cuántos registros se usa cada propiedad, y las propiedades ahora se archivan en vez de borrarse: salen de las fichas, tablas, filtros y formularios, sus valores se guardan, y Propiedades archivadas las restaura con sus permisos por campo y su lógica condicional, o las borra definitivamente. Los objetos propios tienen la misma lista en su página de ajustes.',
      pt: 'A lista de propriedades próprias em Configurações › Dados funciona como a página de propriedades do HubSpot. Busque por rótulo, nome interno, grupo ou descrição, filtre por objeto, tipo e grupo, e exporte para CSV o que estiver na tela. O dono e os admins veem em quantos registros cada propriedade é usada, e as propriedades agora são arquivadas em vez de excluídas: saem dos registros, tabelas, filtros e formulários, os valores ficam guardados, e Propriedades arquivadas as restaura com suas permissões por campo e lógica condicional, ou as exclui de vez. Os objetos próprios têm a mesma lista na sua página de configurações.',
    },
  ],
} satisfies ChangelogEntry;
