import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-13-2327-track-team-documents',
  date: '2026-12-13',
  title: {
    en: 'Track: documents for each team',
    es: 'Track: documentos de cada team',
    pt: 'Track: documentos de cada time',
  },
  items: [
    {
      product: 'track',
      en: 'A team page has a Documents tab next to its issue tabs, like team documents in Linear. It lists Docs pages for the team, such as specs, runbooks and onboarding pages: New document creates a page and opens it in Docs, Add existing searches pages by title, and removing one leaves the page in Docs. Each person sees only the pages they can open in Docs, and the link keeps the tab open.',
      es: 'La página de un team tiene una pestaña Documentos junto a las de sus issues, como los documentos de team de Linear. Lista páginas de Docs del team, como specs, runbooks y páginas de onboarding: Nuevo documento crea una página y la abre en Docs, Agregar existente busca páginas por título, y quitar una deja la página en Docs. Cada persona ve solo las páginas que puede abrir en Docs, y el link deja la pestaña abierta.',
      pt: 'A página de um time tem uma aba Documentos ao lado das abas de issues, como os documentos de time do Linear. Ela lista páginas do Docs do time, como specs, runbooks e páginas de onboarding: Novo documento cria uma página e a abre no Docs, Adicionar existente busca páginas pelo título, e remover uma deixa a página no Docs. Cada pessoa vê só as páginas que pode abrir no Docs, e o link mantém a aba aberta.',
    },
  ],
} satisfies ChangelogEntry;
