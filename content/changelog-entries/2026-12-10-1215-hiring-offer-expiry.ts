import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-10-1215-hiring-offer-expiry',
  date: '2026-12-10',
  title: {
    en: 'Hiring: offers can expire',
    es: 'Hiring: las ofertas pueden vencer',
    pt: 'Hiring: as ofertas podem expirar',
  },
  items: [
    {
      product: 'hiring',
      en: 'When you create an offer you can set a "Valid until" date. The candidate sees it on the offer page, and the whole day counts (UTC). After it, the link no longer accepts or declines and the page says the offer expired. The offer list in the candidate profile shows the date and marks expired offers.',
      es: 'Al crear una oferta podés poner una fecha "Válida hasta". El candidato la ve en la página de la oferta y el día entero cuenta (UTC). Pasada esa fecha, el link ya no acepta ni rechaza y la página avisa que la oferta venció. La lista de ofertas del perfil del candidato muestra la fecha y marca las vencidas.',
      pt: 'Ao criar uma oferta você pode definir uma data "Válida até". O candidato a vê na página da oferta e o dia inteiro conta (UTC). Depois dela, o link não aceita nem recusa mais e a página avisa que a oferta expirou. A lista de ofertas no perfil do candidato mostra a data e marca as expiradas.',
    },
  ],
} satisfies ChangelogEntry;
