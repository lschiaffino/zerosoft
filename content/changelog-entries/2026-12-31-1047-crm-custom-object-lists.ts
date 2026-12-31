import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-1047-crm-custom-object-lists',
  date: '2026-12-31',
  title: {
    en: 'CRM: lists of custom objects',
    es: 'CRM: listas de objetos propios',
    pt: 'CRM: listas de objetos personalizados',
  },
  items: [
    {
      product: 'crm',
      en: 'A new list can now hold the records of one of your custom objects, like custom object segments in HubSpot: pick the object when you create the list. Static lists take the records you search for on the list page. Active lists filter by the primary property, owner, created and last updated date, the object’s own properties and membership of another static list of the same object, and the object’s table filters by Member of list. Deleting a record takes it out of its lists and restoring it from the trash puts it back.',
      es: 'Una lista nueva ahora puede ser de los registros de uno de tus objetos propios, como los segmentos de objetos personalizados de HubSpot: el objeto se elige al crear la lista. Las estáticas suman los registros que buscás en la página de la lista. Las activas filtran por la propiedad primaria, el owner, la fecha de creación y de última actualización, las propiedades del objeto y estar en otra lista estática del mismo objeto, y la tabla del objeto filtra por Miembro de la lista. Borrar un registro lo saca de sus listas y restaurarlo de la papelera lo devuelve.',
      pt: 'Uma lista nova agora pode ser dos registros de um dos seus objetos personalizados, como os segmentos de objetos personalizados do HubSpot: o objeto é escolhido ao criar a lista. As estáticas recebem os registros que você busca na página da lista. As ativas filtram pela propriedade primária, proprietário, data de criação e da última atualização, as propriedades do objeto e estar em outra lista estática do mesmo objeto, e a tabela do objeto filtra por Membro da lista. Excluir um registro o tira das suas listas e restaurá-lo da lixeira o devolve.',
    },
  ],
} satisfies ChangelogEntry;
