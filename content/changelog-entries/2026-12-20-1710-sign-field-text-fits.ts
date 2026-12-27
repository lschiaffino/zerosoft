import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-20-1710-sign-field-text-fits',
  date: '2026-12-20',
  title: {
    en: 'Sign: the date and other filled-in fields fit on a phone, and checkboxes look right in dark mode',
    es: 'Sign: la fecha y los demás campos completados entran en un teléfono, y las casillas se ven bien en modo oscuro',
    pt: 'Sign: a data e os outros campos preenchidos cabem no celular, e as caixas de seleção aparecem certas no modo escuro',
  },
  items: [
    {
      product: 'sign',
      en: 'On the signing page, the date, name and email that Sign fills in used the same text size at any screen width, so on a phone a narrow field cut the date in half. Those fields, and the text and dropdown fields the signer fills in, now use the size and font that the signed PDF will have, scaled to the page on screen, so what the signer sees is what ends up in the document. In dark mode, checkboxes on the document showed as dark gray squares on the white page. They now look the same as in light mode.',
      es: 'En la página de firma, la fecha, el nombre y el email que completa Sign tenían el mismo tamaño de letra en cualquier pantalla, así que en un teléfono un campo angosto cortaba la fecha por la mitad. Esos campos, y los de texto y desplegable que completa quien firma, ahora usan el tamaño y la letra que va a tener el PDF firmado, a la escala de la página en pantalla: lo que ve quien firma es lo que queda en el documento. En modo oscuro, las casillas del documento se veían como cuadrados gris oscuro sobre la página blanca. Ahora se ven igual que en modo claro.',
      pt: 'Na página de assinatura, a data, o nome e o email que o Sign preenche tinham o mesmo tamanho de letra em qualquer tela, então no celular um campo estreito cortava a data pela metade. Esses campos, e os de texto e lista que quem assina preenche, agora usam o tamanho e a fonte que o PDF assinado vai ter, na escala da página na tela: o que quem assina vê é o que fica no documento. No modo escuro, as caixas de seleção do documento apareciam como quadrados cinza-escuros na página branca. Agora aparecem igual ao modo claro.',
    },
  ],
} satisfies ChangelogEntry;
