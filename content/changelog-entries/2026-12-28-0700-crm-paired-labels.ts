import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-crm-paired-labels',
  date: '2026-12-28',
  title: {
    en: 'CRM: association labels with a name for each side',
    es: 'CRM: etiquetas de asociación con un nombre para cada lado',
    pt: 'CRM: rótulos de associação com um nome para cada lado',
  },
  items: [
    {
      product: 'crm',
      en: 'An association label can now have a second name, seen from the other side of the link, like Manager of and Reports to. Owners and admins set it in Settings › Data next to the label, for contacts and companies, deals and contacts, deals and companies, and the labels of each custom object. Each record page shows the name that describes the associated record, and filters and export show both. It works through the API too.',
      es: 'Una etiqueta de asociación ahora puede tener un segundo nombre, el que se ve desde la otra punta del vínculo, como Jefe de y Reporta a. Los owners y admins lo ponen en Ajustes › Datos al lado de la etiqueta, para contactos y empresas, deals y contactos, deals y empresas, y las etiquetas de cada objeto propio. Cada ficha muestra el nombre que describe al registro asociado, y los filtros y el export muestran los dos. También vale por la API.',
      pt: 'Um rótulo de associação agora pode ter um segundo nome, o que se vê do outro lado do vínculo, como Chefe de e Se reporta a. Os owners e admins o definem em Configurações › Dados ao lado do rótulo, para contatos e empresas, negócios e contatos, negócios e empresas, e os rótulos de cada objeto próprio. Cada página mostra o nome que descreve o registro associado, e os filtros e a exportação mostram os dois. Também funciona pela API.',
    },
  ],
} satisfies ChangelogEntry;
