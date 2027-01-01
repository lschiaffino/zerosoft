import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-01-1700-docs-present-from-here',
  date: '2027-01-01',
  title: {
    en: 'Docs: present from any block',
    es: 'Docs: presentá desde cualquier bloque',
    pt: 'Docs: apresente a partir de qualquer bloco',
  },
  items: [
    {
      product: 'docs',
      en: 'Open a block\'s menu (the handle on its left) and choose Present from here. The presentation opens on the slide that holds that block, so you can pick up a review where you left off. From a divider, it opens the slide that comes after it.',
      es: 'Abrí el menú de un bloque (el asa a su izquierda) y elegí Presentar desde acá. La presentación se abre en la diapositiva que tiene ese bloque, así retomás una revisión donde la dejaste. Desde un divisor, se abre la diapositiva que le sigue.',
      pt: 'Abra o menu de um bloco (a alça à esquerda) e escolha Apresentar daqui. A apresentação abre no slide que tem esse bloco, para retomar uma revisão de onde parou. A partir de um divisor, abre o slide seguinte.',
    },
  ],
} satisfies ChangelogEntry;
