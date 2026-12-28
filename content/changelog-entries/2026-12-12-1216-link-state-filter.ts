import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-12-1216-link-state-filter',
  date: '2026-12-12',
  title: {
    en: 'Link: filter the list by state',
    es: 'Link: filtrá la lista por estado',
    pt: 'Link: filtre a lista por estado',
  },
  items: [
    {
      product: 'link',
      en: 'The links list has a new state filter: expired, limit reached, blocked or password protected. Use it to find the links that stopped redirecting and fix or archive them. The same filter works in the API as GET /api/v1/links?state=expired.',
      es: 'La lista de links tiene un filtro nuevo por estado: vencidos, límite alcanzado, bloqueados o con contraseña. Sirve para encontrar los links que dejaron de redirigir y arreglarlos o archivarlos. El mismo filtro funciona en la API como GET /api/v1/links?state=expired.',
      pt: 'A lista de links tem um novo filtro por estado: expirados, limite atingido, bloqueados ou com senha. Serve para achar os links que pararam de redirecionar e corrigi-los ou arquivá-los. O mesmo filtro funciona na API como GET /api/v1/links?state=expired.',
    },
  ],
} satisfies ChangelogEntry;
