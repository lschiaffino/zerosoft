import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-29-0310-track-copy-nested-sub-issues',
  date: '2026-12-29',
  title: {
    en: 'Track: Make a copy brings nested sub-issues too',
    es: 'Track: Hacer una copia también trae los sub-issues anidados',
    pt: 'Track: Fazer uma cópia também traz os sub-issues aninhados',
  },
  items: [
    {
      product: 'track',
      en: 'When you make a copy of an issue and tick "Also copy its sub-issues", the sub-issues of those sub-issues come along too, each one under its own copy, so a whole breakdown copies in one go. Before, only the first level was copied. The original stays as it was, and a copy takes up to 50 sub-issues in total, top levels first.',
      es: 'Cuando hacés una copia de un issue y marcás "Copiar también sus sub-issues", ahora vienen también los sub-issues de esos sub-issues, cada uno debajo de su copia, así un desglose entero se copia de una vez. Antes se copiaba solo el primer nivel. El original queda como estaba, y una copia lleva hasta 50 sub-issues en total, primero los de arriba.',
      pt: 'Quando você faz uma cópia de um issue e marca "Copiar também os seus sub-issues", agora vêm também os sub-issues desses sub-issues, cada um debaixo da sua cópia, então um desdobramento inteiro é copiado de uma vez. Antes só o primeiro nível era copiado. O original fica como estava, e uma cópia leva até 50 sub-issues no total, primeiro os de cima.',
    },
  ],
} satisfies ChangelogEntry;
