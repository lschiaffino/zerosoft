import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-05-0256-crm-hubspot-contact-props',
  date: '2026-12-05',
  title: {
    en: 'CRM: mobile phone, address and time zone in the HubSpot sync',
    es: 'CRM: celular, dirección y zona horaria en el sync con HubSpot',
    pt: 'CRM: celular, endereço e fuso horário no sync com o HubSpot',
  },
  items: [
    {
      product: 'crm',
      en: 'The two-way HubSpot sync now brings over and writes back a contact’s mobile phone, street address, state or region, postal code and time zone. A time zone goes back as the matching HubSpot option, and a value that already matches on both sides is never sent again or shown as a conflict.',
      es: 'El sync de dos vías con HubSpot ahora trae y devuelve el celular, la dirección, la provincia o estado, el código postal y la zona horaria del contacto. La zona horaria vuelve como la opción equivalente de HubSpot, y un valor que ya es igual en los dos lados no se vuelve a mandar ni aparece como conflicto.',
      pt: 'O sync bidirecional com o HubSpot agora traz e devolve o celular, o endereço, o estado ou região, o CEP e o fuso horário do contato. O fuso horário volta como a opção equivalente do HubSpot, e um valor que já é igual nos dois lados não é enviado de novo nem aparece como conflito.',
    },
  ],
} satisfies ChangelogEntry;
