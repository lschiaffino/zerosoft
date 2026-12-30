import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-30-1130-track-triage-long-titles',
  date: '2026-12-30',
  title: {
    en: 'Track: long titles in Triage no longer hide when an issue arrived',
    es: 'Track: los títulos largos en Triage ya no tapan cuándo llegó el issue',
    pt: 'Track: títulos longos no Triage não escondem mais quando o issue chegou',
  },
  items: [
    {
      product: 'track',
      en: 'In the Triage list, a long issue title now ends in "…" inside its row, and the time it arrived ("4 minutes ago") stays visible at the top right, on the phone and on the computer. Before, the row grew as wide as the whole title, the time ended up out of sight and the list could scroll sideways.',
      es: 'En la lista de Triage, un título largo ahora termina en "…" dentro de su fila, y la hora en que llegó ("hace 4 minutos") se sigue viendo arriba a la derecha, en el teléfono y en la compu. Antes la fila se estiraba lo que medía el título entero, la hora quedaba fuera de la vista y la lista se podía correr de costado.',
      pt: 'Na lista do Triage, um título longo agora termina em "…" dentro da sua linha, e a hora em que chegou ("há 4 minutos") continua visível no canto superior direito, no celular e no computador. Antes a linha ficava tão larga quanto o título inteiro, a hora saía da vista e a lista podia rolar para o lado.',
    },
  ],
} satisfies ChangelogEntry;
