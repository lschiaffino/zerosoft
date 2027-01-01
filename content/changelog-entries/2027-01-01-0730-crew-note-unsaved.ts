import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-01-0730-crew-note-unsaved',
  date: '2027-01-01',
  title: {
    en: 'Crew: a diff note you are writing is no longer lost by accident',
    es: 'Crew: una nota del diff que estás escribiendo ya no se pierde por accidente',
    pt: 'Crew: uma nota do diff que você está escrevendo não se perde mais por acidente',
  },
  items: [
    {
      product: 'crew',
      en: 'Pressing Esc on a diff note with unsaved text used to close it and throw the text away. Now the note stays open and asks you to press Esc again to discard it. Tapping the + on another line no longer replaces the note you are writing either: it stays open until you save or cancel it. A note with nothing new still closes with a single Esc, and Cancel still discards right away.',
      es: 'Apretar Esc en una nota del diff con texto sin guardar la cerraba y tiraba lo escrito. Ahora la nota queda abierta y te pide que apretes Esc otra vez para descartarlo. Tocar el + de otra línea tampoco reemplaza la nota que estás escribiendo: queda abierta hasta que la guardes o la canceles. Una nota sin nada nuevo se sigue cerrando con un solo Esc, y Cancelar sigue descartando de una.',
      pt: 'Apertar Esc em uma nota do diff com texto não salvo fechava a nota e jogava o texto fora. Agora a nota fica aberta e pede para você apertar Esc de novo para descartar. Tocar no + de outra linha também não substitui mais a nota que você está escrevendo: ela fica aberta até você salvar ou cancelar. Uma nota sem nada novo continua fechando com um só Esc, e Cancelar continua descartando na hora.',
    },
  ],
} satisfies ChangelogEntry;
