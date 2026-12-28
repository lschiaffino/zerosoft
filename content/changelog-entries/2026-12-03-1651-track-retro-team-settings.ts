import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-03-track-retro-team-settings',
  date: '2026-12-03',
  title: {
    en: 'Track team settings read whole in the Retro look',
    es: 'Los ajustes del team de Track se leen enteros en el aspecto Retro',
    pt: 'As configurações do time do Track aparecem inteiras no aspecto Retro',
  },
  items: [
    {
      product: 'track',
      en: 'In the Retro look, the title bar of the team settings panel kept shrinking when a tab had a long list (like many labels), and "Team settings" was cut off at the top. The bar now keeps its height on every tab, in light and dark and on the phone. On the phone, the colors for a new label wrap to a second line instead of running past the panel.',
      es: 'En el aspecto Retro, la barra de título del panel de ajustes del team se achicaba cuando una pestaña tenía una lista larga (por ejemplo, muchos labels) y "Team settings" quedaba cortado arriba. Ahora la barra mantiene su alto en todas las pestañas, en claro, en oscuro y en el teléfono. En el teléfono, los colores de un label nuevo bajan a una segunda línea en vez de salirse del panel.',
      pt: 'No aspecto Retro, a barra de título do painel de configurações do time encolhia quando uma aba tinha uma lista longa (por exemplo, muitos labels) e "Team settings" ficava cortado em cima. Agora a barra mantém a altura em todas as abas, no claro, no escuro e no celular. No celular, as cores de um label novo descem para uma segunda linha em vez de sair do painel.',
    },
  ],
} satisfies ChangelogEntry;
