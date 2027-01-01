import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-01-crm-note-images-leads-objects',
  date: '2027-01-01',
  title: {
    en: 'CRM: images in lead and custom object notes',
    es: 'CRM: imágenes en las notas de leads y objetos propios',
    pt: 'CRM: imagens nas notas de leads e objetos próprios',
  },
  items: [
    {
      product: 'crm',
      en: 'Notes on leads and on custom object records now keep pasted, dropped or /image images too, from the record and from the preview, also when you edit a note. Same rules as the other records: PNG, JPG, GIF or WebP up to 1 MB, up to 10 per note, and only people who can see the record can open them.',
      es: 'Las notas de leads y de registros de objetos propios ahora también guardan las imágenes pegadas, soltadas o agregadas con /image, desde la ficha y desde la vista previa, también al editar una nota. Las mismas reglas que en los demás registros: PNG, JPG, GIF o WebP de hasta 1 MB, hasta 10 por nota, y solo las abre quien ve el registro.',
      pt: 'As notas de leads e de registros de objetos próprios agora também guardam as imagens coladas, soltas ou adicionadas com /image, pela página do registro e pela prévia, também ao editar uma nota. As mesmas regras dos outros registros: PNG, JPG, GIF ou WebP de até 1 MB, até 10 por nota, e só quem vê o registro consegue abri-las.',
    },
  ],
} satisfies ChangelogEntry;
