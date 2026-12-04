import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-04-2030-inbox-email-inline-images',
  date: '2026-12-04',
  title: {
    en: 'Inbox: images that come inside an email show in place',
    es: 'Inbox: las imágenes que vienen dentro de un correo se ven en su lugar',
    pt: 'Inbox: as imagens que vêm dentro de um e-mail aparecem no lugar',
  },
  items: [
    {
      product: 'inbox',
      en: 'A logo in a signature or an image pasted into the text of an email now shows where the sender put it, without pressing Load images, because it travels inside the email and nobody learns that you opened it. Images from outside still wait for Load images. Before, these showed as a broken image.',
      es: 'El logo de una firma o una imagen pegada en el texto de un correo ahora se ve donde la puso quien lo mandó, sin tocar Cargar imágenes, porque viaja dentro del correo y nadie se entera de que lo abriste. Las imágenes de afuera siguen esperando a Cargar imágenes. Antes se veían como una imagen rota.',
      pt: 'O logo de uma assinatura ou uma imagem colada no texto de um e-mail agora aparece onde quem enviou colocou, sem tocar em Carregar imagens, porque viaja dentro do e-mail e ninguém fica sabendo que você abriu. As imagens de fora continuam esperando Carregar imagens. Antes apareciam como uma imagem quebrada.',
    },
  ],
} satisfies ChangelogEntry;
