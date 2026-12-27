import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-17-0432-sign-paused',
  date: '2026-12-17',
  title: {
    en: 'Sign is paused for new workspaces',
    es: 'Sign está en pausa para los workspaces nuevos',
    pt: 'O Sign está pausado para workspaces novos',
  },
  items: [
    {
      product: 'sign',
      en: 'Workspaces that already use Sign keep it as it was. New workspaces don\'t get Sign for now; if you need it, contact support.',
      es: 'Los workspaces que ya usan Sign lo siguen teniendo como antes. Los workspaces nuevos no tienen Sign por ahora; si lo necesitás, escribile a soporte.',
      pt: 'Os workspaces que já usam o Sign continuam com ele como antes. Workspaces novos não têm o Sign por enquanto; se você precisar, fale com o suporte.',
    },
  ],
} satisfies ChangelogEntry;
