import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-1154-docs-paste-web-image',
  date: '2026-12-28',
  title: {
    en: 'Docs: paste an image copied from a web page',
    es: 'Docs: pegá una imagen copiada de una página web',
    pt: 'Docs: cole uma imagem copiada de uma página web',
  },
  items: [
    {
      product: 'docs',
      en: 'Right-clicking an image on a web page, choosing "Copy image" and pasting it into a page did nothing. It now uploads the image and adds it as an image block, like a screenshot. Text copied from Word, Excel or a web page still pastes as text, even though those apps also put a picture of the selection on the clipboard.',
      es: 'Hacer clic derecho en una imagen de una página web, elegir "Copiar imagen" y pegarla en una página no hacía nada. Ahora la imagen se sube y entra como bloque de imagen, igual que una captura de pantalla. El texto copiado de Word, Excel o una página web se sigue pegando como texto, aunque esas apps también dejen una imagen de lo copiado en el portapapeles.',
      pt: 'Clicar com o botão direito em uma imagem de uma página web, escolher "Copiar imagem" e colar em uma página não fazia nada. Agora a imagem é enviada e entra como bloco de imagem, igual a uma captura de tela. O texto copiado do Word, do Excel ou de uma página web continua sendo colado como texto, mesmo que esses apps também deixem uma imagem do que foi copiado na área de transferência.',
    },
  ],
} satisfies ChangelogEntry;
