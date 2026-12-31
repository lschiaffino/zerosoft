import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-18-2047-wa-location-card',
  date: '2026-12-18',
  title: {
    en: 'Lines and Inbox: locations look like WhatsApp',
    es: 'Lines e Inbox: las ubicaciones se ven como en WhatsApp',
    pt: 'Lines e Inbox: as localizações aparecem como no WhatsApp',
  },
  items: [
    {
      product: 'groups',
      en: 'A shared location showed its coordinates under the map. Now a named place shows the map, its name and address, and a dropped pin shows only the map, as on WhatsApp. The map still opens the place.',
      es: 'Una ubicación compartida mostraba sus coordenadas debajo del mapa. Ahora un lugar con nombre muestra el mapa, el nombre y la dirección, y un pin suelto muestra solo el mapa, como en WhatsApp. El mapa sigue abriendo el lugar.',
      pt: 'Uma localização compartilhada mostrava as coordenadas embaixo do mapa. Agora um lugar com nome mostra o mapa, o nome e o endereço, e um pin solto mostra só o mapa, como no WhatsApp. O mapa continua abrindo o lugar.',
    },
    {
      product: 'inbox',
      en: 'The same change in WhatsApp chats in Inbox.',
      es: 'El mismo cambio en los chats de WhatsApp de Inbox.',
      pt: 'A mesma mudança nas conversas de WhatsApp do Inbox.',
    },
  ],
} satisfies ChangelogEntry;
