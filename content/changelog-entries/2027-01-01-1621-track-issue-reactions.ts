import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-01-1621-track-issue-reactions',
  date: '2027-01-01',
  title: {
    en: 'Track: react to an issue with an emoji',
    es: 'Track: reaccioná a un issue con un emoji',
    pt: 'Track: reaja a um issue com um emoji',
  },
  items: [
    {
      product: 'track',
      en: 'The bar under an issue description has a reaction button, like in Linear. Pick an emoji and it shows as a chip with its count; hover it to see who reacted, and click your own to take it back. Comments already had reactions; now the issue has its own.',
      es: 'La barra debajo de la descripción de un issue tiene un botón de reacciones, como en Linear. Elegí un emoji y queda como un chip con su cuenta; pasá el mouse para ver quién reaccionó y hacé clic en la tuya para sacarla. Los comentarios ya tenían reacciones; ahora el issue tiene las suyas.',
      pt: 'A barra abaixo da descrição de um issue tem um botão de reações, como no Linear. Escolha um emoji e ele aparece como um chip com a contagem; passe o mouse para ver quem reagiu e clique na sua para tirá-la. Os comentários já tinham reações; agora o issue tem as suas.',
    },
  ],
} satisfies ChangelogEntry;
