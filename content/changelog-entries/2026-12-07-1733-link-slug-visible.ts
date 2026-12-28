import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-07-link-slug-visible',
  date: '2026-12-07',
  title: {
    en: 'Link: the list always shows the slug of each short link',
    es: 'Link: la lista muestra siempre el slug de cada link corto',
    pt: 'Link: a lista mostra sempre o slug de cada link curto',
  },
  items: [
    {
      product: 'link',
      en: 'On a laptop screen with the sidebar open, the Link column cut the short link at the end, so "go.acme.com/newsletter" could show as "go.acme.com/new…" and two links looked the same. Now the domain is shortened first and the slug stays readable. Hover the link to see it in full.',
      es: 'En una pantalla de notebook con el sidebar abierto, la columna Link cortaba el link corto al final: "go.acme.com/newsletter" podía verse como "go.acme.com/new…" y dos links parecían iguales. Ahora se acorta primero el dominio y el slug queda legible. Pasá el mouse por el link para verlo entero.',
      pt: 'Numa tela de notebook com a barra lateral aberta, a coluna Link cortava o link curto no final: "go.acme.com/newsletter" podia aparecer como "go.acme.com/new…" e dois links pareciam iguais. Agora o domínio é encurtado primeiro e o slug fica legível. Passe o mouse sobre o link para vê-lo inteiro.',
    },
  ],
} satisfies ChangelogEntry;
