import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-0930-track-description-history',
  date: '2026-12-25',
  title: {
    en: 'Track: description history, with restore',
    es: 'Track: historial de la descripción, con restaurar',
    pt: 'Track: histórico da descrição, com restaurar',
  },
  items: [
    {
      product: 'track',
      en: 'An issue now keeps the earlier versions of its description. Open the "…" menu of the issue and choose "Description history…" to read what it said before each change, see who changed it and when, and restore a version. Restoring never loses the current text: it is kept as one more version. Track keeps the last 30 versions per issue, starting with changes made from now on.',
      es: 'Un issue ahora guarda las versiones anteriores de su descripción. Abrí el menú "…" del issue y elegí "Historial de la descripción…" para leer qué decía antes de cada cambio, ver quién la cambió y cuándo, y restaurar una versión. Restaurar nunca pierde el texto actual: queda como una versión más. Track guarda las últimas 30 versiones por issue, a partir de los cambios que se hagan desde ahora.',
      pt: 'Um issue agora guarda as versões anteriores da sua descrição. Abra o menu "…" do issue e escolha "Histórico da descrição…" para ler o que ela dizia antes de cada mudança, ver quem a mudou e quando, e restaurar uma versão. Restaurar nunca perde o texto atual: ele fica como mais uma versão. O Track guarda as últimas 30 versões por issue, a partir das mudanças feitas de agora em diante.',
    },
  ],
} satisfies ChangelogEntry;
