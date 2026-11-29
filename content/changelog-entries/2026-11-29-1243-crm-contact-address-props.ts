import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-1243-crm-contact-address-props',
  date: '2026-11-29',
  title: {
    en: 'CRM: mobile phone, address, time zone and LinkedIn on every contact',
    es: 'CRM: celular, dirección, zona horaria y LinkedIn en cada contacto',
    pt: 'CRM: celular, endereço, fuso horário e LinkedIn em cada contato',
  },
  items: [
    {
      product: 'crm',
      en: 'Contacts now have mobile phone, street address, state or region, postal code, time zone and LinkedIn as built-in properties, like HubSpot. They show on the record (with a new Address card) and the preview, and work in filters, forms, the create form, merge, workflows, export and the AI assistant. CSV imports map columns such as Mobile, Zip or Time zone on their own, and the HubSpot import brings mobile phone, address, state, postal code and time zone over.',
      es: 'Los contactos ahora tienen celular, dirección, provincia o estado, código postal, zona horaria y LinkedIn como propiedades de fábrica, como en HubSpot. Se ven en la ficha (con una tarjeta nueva de Dirección) y en la vista previa, y funcionan en filtros, formularios, el alta, el merge, los workflows, la exportación y el asistente de IA. El import CSV mapea solas columnas como Mobile, Zip o Time zone, y el import de HubSpot trae el celular, la dirección, la provincia, el código postal y la zona horaria.',
      pt: 'Os contatos agora têm celular, endereço, estado ou região, CEP, fuso horário e LinkedIn como propriedades padrão, como no HubSpot. Aparecem no registro (com um novo cartão de Endereço) e na prévia, e funcionam em filtros, formulários, no cadastro, no merge, nos workflows, na exportação e no assistente de IA. A importação CSV mapeia sozinha colunas como Mobile, Zip ou Time zone, e a importação do HubSpot traz o celular, o endereço, o estado, o CEP e o fuso horário.',
    },
  ],
} satisfies ChangelogEntry;
