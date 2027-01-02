import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-02-0355-docs-present-people',
  date: '2027-01-02',
  title: {
    en: 'Docs: person columns show up when you present',
    es: 'Docs: las columnas de personas aparecen al presentar',
    pt: 'Docs: as colunas de pessoas aparecem ao apresentar',
  },
  items: [
    {
      product: 'docs',
      en: 'When you presented a page from the editor, databases on a slide lost their Person, Created by and Last edited by columns. Those columns now appear on the slide with the names, as they do on the page.',
      es: 'Cuando presentabas una página desde el editor, las bases de una diapositiva perdían las columnas Persona, Creado por y Editado por. Ahora esas columnas aparecen en la diapositiva con los nombres, como en la página.',
      pt: 'Quando você apresentava uma página pelo editor, os bancos de um slide perdiam as colunas Pessoa, Criado por e Editado por. Agora essas colunas aparecem no slide com os nomes, como na página.',
    },
  ],
} satisfies ChangelogEntry;
