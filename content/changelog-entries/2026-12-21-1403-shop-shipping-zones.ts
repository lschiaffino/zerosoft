import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-21-1403-shop-shipping-zones',
  date: '2026-12-21',
  title: {
    en: 'Shop: shipping rates by province or postal code',
    es: 'Shop: tarifas de envío por provincia o código postal',
    pt: 'Shop: tarifas de frete por estado ou CEP',
  },
  items: [
    {
      product: 'shop',
      en: 'In App settings › Shipping, a flat or weight rate can now apply to some provinces or states, or to some postal codes: prefixes like C14 or ranges of the first digits like 1000-1499. At checkout, when the address falls in a zone, that rate replaces the rates for the whole country, so a surcharge for a far province can’t be skipped by picking the general rate. Rates without a zone work as before.',
      es: 'En Ajustes de la app › Envíos, una tarifa fija o por peso ahora puede aplicar solo a algunas provincias o estados, o a algunos códigos postales: prefijos como C14 o rangos de los primeros dígitos como 1000-1499. En el checkout, cuando la dirección cae en una zona, esa tarifa reemplaza a las de todo el país, así un recargo para una provincia lejana no se esquiva eligiendo la tarifa general. Las tarifas sin zona funcionan como antes.',
      pt: 'Em Ajustes do app › Frete, uma tarifa fixa ou por peso agora pode valer só para alguns estados, ou para alguns CEPs: prefixos como 01 ou faixas dos primeiros dígitos como 01000-05999. No checkout, quando o endereço cai em uma zona, essa tarifa substitui as do país inteiro, então um adicional para um estado distante não é evitado escolhendo a tarifa geral. Tarifas sem zona funcionam como antes.',
    },
  ],
} satisfies ChangelogEntry;
