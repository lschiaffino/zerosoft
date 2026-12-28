import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-27-crm-object-link-labels',
  date: '2026-12-27',
  title: {
    en: 'CRM: association labels for custom objects',
    es: 'CRM: etiquetas de asociación en los objetos propios',
    pt: 'CRM: rótulos de associação nos objetos próprios',
  },
  items: [
    {
      product: 'crm',
      en: 'Each custom object now has its own association labels, like in HubSpot: in Settings › Data, owners and admins add labels such as Owner or Driver for a Vehicles object. On a record page, each associated contact, company, deal, lead, ticket or other record gets up to 10 of them, picked with checkboxes, and they show and can be changed from the other side too. Between two records you can use the labels of both objects. They are also in the API.',
      es: 'Cada objeto propio ahora tiene sus etiquetas de asociación, como en HubSpot: en Ajustes › Datos, los owners y admins suman etiquetas como Dueño o Conductor para un objeto Vehículos. En la ficha de un registro, cada contacto, empresa, deal, lead, ticket u otro registro asociado lleva hasta 10, elegidas con casillas, y se ven y se cambian también desde la otra punta. Entre dos registros se pueden usar las de los dos objetos. También están en la API.',
      pt: 'Cada objeto próprio agora tem seus rótulos de associação, como no HubSpot: em Configurações › Dados, os owners e admins adicionam rótulos como Proprietário ou Motorista para um objeto Veículos. Na página de um registro, cada contato, empresa, negócio, lead, ticket ou outro registro associado leva até 10, escolhidos com caixas de seleção, e eles aparecem e podem ser trocados também do outro lado. Entre dois registros dá para usar os dos dois objetos. Também estão na API.',
    },
  ],
} satisfies ChangelogEntry;
