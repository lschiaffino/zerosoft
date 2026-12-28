import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-1327-crm-assoc-labels-stack',
  date: '2026-12-28',
  title: {
    en: 'CRM: association labels read in full on the phone',
    es: 'CRM: las etiquetas de asociación se leen enteras en el teléfono',
    pt: 'CRM: os rótulos de associação aparecem inteiros no celular',
  },
  items: [
    {
      product: 'crm',
      en: 'In Settings › Data, on narrow screens the two names of a paired association label now go one under the other, each with the title of its side, instead of side by side and cut off.',
      es: 'En Ajustes › Datos, en pantallas angostas los dos nombres de una etiqueta de asociación pareada ahora van uno abajo del otro, cada uno con el título de su lado, en lugar de lado a lado y cortados.',
      pt: 'Em Ajustes › Dados, em telas estreitas os dois nomes de um rótulo de associação pareado agora ficam um embaixo do outro, cada um com o título do seu lado, em vez de lado a lado e cortados.',
    },
  ],
} satisfies ChangelogEntry;
