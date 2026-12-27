import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-22-1401-pulse-person-events-filter',
  date: '2026-12-22',
  title: {
    en: 'Pulse: filter a person\'s events',
    es: 'Pulse: filtrá los eventos de una persona',
    pt: 'Pulse: filtre os eventos de uma pessoa',
  },
  items: [
    {
      product: 'pulse',
      en: 'The events on a person\'s page can be filtered by event name (with how many times they sent each one), searched by event, path or URL, and narrowed with event property filters. Older events keep the same filters as you load them.',
      es: 'Los eventos de la página de una persona se filtran por nombre (con cuántas veces mandó cada uno), se buscan por evento, ruta o URL y se acotan con filtros de propiedades del evento. Al cargar eventos anteriores se mantienen los mismos filtros.',
      pt: 'Os eventos da página de uma pessoa podem ser filtrados por nome (com quantas vezes ela mandou cada um), buscados por evento, caminho ou URL e restringidos com filtros de propriedades do evento. Ao carregar eventos anteriores, os mesmos filtros continuam.',
    },
  ],
} satisfies ChangelogEntry;
