import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-01-crm-note-images',
  date: '2027-01-01',
  title: {
    en: 'CRM: images in notes',
    es: 'CRM: imágenes en las notas',
    pt: 'CRM: imagens nas notas',
  },
  items: [
    {
      product: 'crm',
      en: 'Paste a screenshot, drop an image or type /image in a note on a contact, company, deal or ticket, from the record or from the preview, and it stays inside the note. It also works when you edit a note. Images can be PNG, JPG, GIF or WebP up to 1 MB, up to 10 per note, and only people who can see the record can open them.',
      es: 'Pegá una captura, soltá una imagen o escribí /image en una nota de un contacto, una empresa, un deal o un ticket, desde la ficha o desde la vista previa, y queda dentro de la nota. También al editar una nota. Las imágenes pueden ser PNG, JPG, GIF o WebP de hasta 1 MB, hasta 10 por nota, y solo las abre quien ve el registro.',
      pt: 'Cole uma captura de tela, solte uma imagem ou digite /image em uma nota de um contato, empresa, negócio ou ticket, pela página do registro ou pela prévia, e ela fica dentro da nota. Também ao editar uma nota. As imagens podem ser PNG, JPG, GIF ou WebP de até 1 MB, até 10 por nota, e só quem vê o registro consegue abri-las.',
    },
  ],
} satisfies ChangelogEntry;
