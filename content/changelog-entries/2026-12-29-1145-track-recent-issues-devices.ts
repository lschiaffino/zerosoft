import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-29-1145-track-recent-issues-devices',
  date: '2026-12-29',
  title: {
    en: 'Track: recently viewed issues follow you to every device',
    es: 'Track: los issues vistos hace poco te siguen a cada dispositivo',
    pt: 'Track: os issues vistos recentemente acompanham você em cada dispositivo',
  },
  items: [
    {
      product: 'track',
      en: 'The issues you opened lately now show up in Track › Search and in ⌘K on any device where you sign in, not only in the browser where you opened them. Open an issue on your laptop and it is at the top of the list on your phone. Clear empties the list everywhere, and each person keeps their own list per workspace.',
      es: 'Los issues que abriste hace poco ahora aparecen en Track › Search y en ⌘K en cualquier dispositivo donde entres, no solo en el navegador donde los abriste. Abrís un issue en la compu y está primero en la lista del teléfono. Borrar vacía la lista en todos lados, y cada persona tiene su propia lista en cada workspace.',
      pt: 'Os issues que você abriu recentemente agora aparecem no Track › Search e no ⌘K em qualquer dispositivo onde você entrar, não só no navegador onde os abriu. Você abre um issue no computador e ele aparece no topo da lista no celular. Limpar esvazia a lista em todos os lugares, e cada pessoa tem a sua própria lista em cada workspace.',
    },
  ],
} satisfies ChangelogEntry;
