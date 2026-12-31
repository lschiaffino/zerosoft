import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-30-0740-docs-media-touch',
  date: '2026-12-30',
  title: {
    en: 'Docs: image buttons on your phone only work once you can see them',
    es: 'Docs: en el teléfono, los botones de una imagen funcionan cuando los ves',
    pt: 'Docs: no celular, os botões de uma imagem só funcionam quando você os vê',
  },
  items: [
    {
      product: 'docs',
      en: 'On a phone, tapping the corner of an image or file could download it or open Replace file through buttons you couldn’t see yet. Now the first tap selects the block and shows its buttons, and the next tap uses them. The buttons are also big enough for a finger.',
      es: 'En el teléfono, tocar la esquina de una imagen o un archivo podía bajarlo o abrir Reemplazar archivo con botones que todavía no se veían. Ahora el primer toque elige el bloque y muestra sus botones, y el siguiente los usa. Además, los botones tienen tamaño para tocarlos con el dedo.',
      pt: 'No celular, tocar no canto de uma imagem ou arquivo podia baixá-lo ou abrir Substituir arquivo com botões que ainda não apareciam. Agora o primeiro toque seleciona o bloco e mostra os botões, e o toque seguinte os usa. Os botões também têm tamanho para tocar com o dedo.',
    },
  ],
} satisfies ChangelogEntry;
