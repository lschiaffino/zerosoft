import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-30-1616-site-hero-tool-count',
  date: '2026-12-30',
  title: {
    en: 'Home: the right count of tools zerosoft replaces',
    es: 'Inicio: la cuenta correcta de herramientas que reemplaza zerosoft',
    pt: 'Início: a contagem certa de ferramentas que o zerosoft substitui',
  },
  items: [
    {
      product: 'platform',
      en: 'The first line of the home page said "HubSpot, Calendly, Linear, Notion, Bitly and 14 more", which adds up to 19 tools for 22 apps. It now says 17 more, and the number follows the list of apps as new ones ship.',
      es: 'La primera frase del inicio decía "HubSpot, Calendly, Linear, Notion, Bitly y 14 productos más": 19 herramientas para 22 apps. Ahora dice 17 más, y el número sigue la lista de apps cuando sale una nueva.',
      pt: 'A primeira frase do início dizia "HubSpot, Calendly, Linear, Notion, Bitly e mais 14 produtos": 19 ferramentas para 22 apps. Agora diz mais 17, e o número acompanha a lista de apps quando sai uma nova.',
    },
  ],
} satisfies ChangelogEntry;
