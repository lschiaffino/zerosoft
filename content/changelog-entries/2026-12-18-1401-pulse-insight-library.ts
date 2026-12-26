import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-18-1401-pulse-insight-library',
  date: '2026-12-18',
  title: {
    en: 'Pulse: search and filter saved insights',
    es: 'Pulse: buscar y filtrar los insights guardados',
    pt: 'Pulse: buscar e filtrar os insights salvos',
  },
  items: [
    {
      product: 'pulse',
      en: 'The Insights page now has a search box and two filters, Type and Created by, and shows who created each insight and when it was last modified. The filters combine, Esc clears the search, and the counter says how many of the total match. Renaming or deleting keeps the filters you set.',
      es: 'La página de Insights ahora tiene un buscador y dos filtros, Tipo y Creado por, y muestra quién creó cada insight y cuándo se editó por última vez. Los filtros se combinan, Esc borra la búsqueda y el contador dice cuántos del total coinciden. Renombrar o borrar no pierde los filtros que pusiste.',
      pt: 'A página de Insights agora tem uma busca e dois filtros, Tipo e Criado por, e mostra quem criou cada insight e quando foi editado pela última vez. Os filtros se combinam, Esc limpa a busca e o contador diz quantos do total correspondem. Renomear ou apagar mantém os filtros que você definiu.',
    },
  ],
} satisfies ChangelogEntry;
