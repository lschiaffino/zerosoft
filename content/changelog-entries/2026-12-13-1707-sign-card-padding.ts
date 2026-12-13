import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-13-1707-sign-card-padding',
  date: '2026-12-13',
  title: {
    en: 'Sign: envelope details with room inside each card',
    es: 'Sign: el detalle del sobre con aire adentro de cada tarjeta',
    pt: 'Sign: o detalhe do envelope com espaço dentro de cada cartão',
  },
  items: [
    {
      product: 'sign',
      en: 'On an envelope page, the Recipients, Document, SHA-256 hashes and Timeline cards and the action buttons have an inner margin: titles and text no longer touch the card border, on the computer and on the phone, in light and dark mode.',
      es: 'En la página de un sobre, las tarjetas de Destinatarios, Documento, Hashes SHA-256 y Línea de tiempo y los botones de acciones tienen margen interior: los títulos y el texto ya no tocan el borde de la tarjeta, en la compu y en el teléfono, en modo claro y oscuro.',
      pt: 'Na página de um envelope, os cartões de Destinatários, Documento, Hashes SHA-256 e Linha do tempo e os botões de ações têm margem interna: títulos e texto não encostam mais na borda do cartão, no computador e no celular, no modo claro e escuro.',
    },
  ],
} satisfies ChangelogEntry;
