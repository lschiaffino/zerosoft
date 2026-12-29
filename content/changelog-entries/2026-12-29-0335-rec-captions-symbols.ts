import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-29-0335-rec-captions-symbols',
  date: '2026-12-29',
  title: {
    en: 'Rec: captions keep <, > and & and every line of text',
    es: 'Rec: los subtítulos muestran <, > y & y todo el texto',
    pt: 'Rec: as legendas mostram <, > e & e todo o texto',
  },
  items: [
    {
      product: 'rec',
      en: 'When a transcript line had a < or a & (like "x < 5" or "<div>"), the player read it as formatting and the captions lost words. A transcript with blank lines inside a segment also cut the caption short. Captions now show the text exactly as in the transcript, on one line per caption.',
      es: 'Cuando una línea de la transcripción tenía un < o un & (como "x < 5" o "<div>"), el reproductor lo tomaba como formato y los subtítulos perdían palabras. Una transcripción con líneas en blanco dentro de un tramo también cortaba el subtítulo. Ahora los subtítulos muestran el texto tal como está en la transcripción, en una línea por subtítulo.',
      pt: 'Quando uma linha da transcrição tinha um < ou um & (como "x < 5" ou "<div>"), o player lia como formatação e as legendas perdiam palavras. Uma transcrição com linhas em branco dentro de um trecho também cortava a legenda. Agora as legendas mostram o texto exatamente como está na transcrição, em uma linha por legenda.',
    },
  ],
} satisfies ChangelogEntry;
