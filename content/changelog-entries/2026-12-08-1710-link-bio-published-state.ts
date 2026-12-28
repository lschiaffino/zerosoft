import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-08-link-bio-published-state',
  date: '2026-12-08',
  title: {
    en: 'Link: the bio page editor says whether your page is live',
    es: 'Link: el editor de la página bio dice si tu página está en línea',
    pt: 'Link: o editor da página bio diz se a sua página está no ar',
  },
  items: [
    {
      product: 'link',
      en: 'The bio page form said "Published at /@handle" even when the page was off, so it was easy to think it was public. It now says when the page is not published and how to publish it. Once you save it published, the address becomes a link and View page shows up at the top without reloading.',
      es: 'El formulario de la página bio decía "Se publica en /@handle" aunque la página estuviera apagada, y era fácil creer que ya era pública. Ahora dice cuando la página no está publicada y cómo publicarla. Al guardarla publicada, la dirección pasa a ser un link y Ver página aparece arriba sin recargar.',
      pt: 'O formulário da página bio dizia "Publicada em /@handle" mesmo com a página desligada, e era fácil achar que já estava pública. Agora diz quando a página não está publicada e como publicá-la. Ao salvá-la publicada, o endereço vira um link e Ver página aparece no topo sem recarregar.',
    },
  ],
} satisfies ChangelogEntry;
