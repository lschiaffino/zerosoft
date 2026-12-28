import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-05-0906-lines-details-long-name',
  date: '2026-12-05',
  title: {
    en: 'Lines: a long contact name fits in the chat info',
    es: 'Lines: un nombre de contacto largo entra en la info del chat',
    pt: 'Lines: um nome de contato longo cabe nas informações da conversa',
  },
  items: [
    {
      product: 'groups',
      en: 'In the info of a one-to-one chat, the "Block <name>" button ran past the edge of the panel when the name was long, cut off with no ellipsis (and wider than the screen on a phone). It now fits in the panel and ends in "…"; the full text shows on hover.',
      es: 'En la info de un chat 1:1, el botón "Bloquear a <nombre>" se salía del panel cuando el nombre era largo, cortado sin "…" (y más ancho que la pantalla en el teléfono). Ahora entra en el panel y termina en "…"; el texto entero aparece al pasar el mouse.',
      pt: 'Nas informações de uma conversa 1:1, o botão "Bloquear <nome>" passava da borda do painel quando o nome era longo, cortado sem "…" (e mais largo que a tela no celular). Agora cabe no painel e termina em "…"; o texto inteiro aparece ao passar o mouse.',
    },
  ],
} satisfies ChangelogEntry;
