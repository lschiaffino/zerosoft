import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-01-1640-site-product-tagline-balance',
  date: '2027-01-01',
  title: {
    en: 'Site: product page subtitles break evenly',
    es: 'Sitio: la bajada de cada producto corta en renglones parejos',
    pt: 'Site: o subtítulo de cada produto quebra em linhas equilibradas',
  },
  items: [
    {
      product: 'platform',
      en: 'On many product pages the subtitle under the app name left one word alone on its last line, mostly in Spanish and Portuguese, where it was usually the name of the tool the app replaces. The lines now come out even, in every language, on desktop and on phones.',
      es: 'En muchas páginas de producto, la bajada debajo del nombre de la app dejaba una palabra sola en el último renglón, casi siempre el nombre de la herramienta que reemplaza ("La alternativa open source a / Periskope"). Ahora los renglones salen parejos, en los tres idiomas, en la compu y en el teléfono.',
      pt: 'Em muitas páginas de produto, o subtítulo embaixo do nome do app deixava uma palavra sozinha na última linha, quase sempre o nome da ferramenta que ele substitui ("A alternativa open source ao / Periskope"). Agora as linhas saem equilibradas, nos três idiomas, no computador e no celular.',
    },
  ],
} satisfies ChangelogEntry;
