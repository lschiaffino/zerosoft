import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-27-1600-docs-find-in-page',
  date: '2026-12-27',
  title: {
    en: 'Docs: find text in the page you have open with Cmd+F',
    es: 'Docs: buscá texto en la página que tenés abierta con Cmd+F',
    pt: 'Docs: busque texto na página aberta com Cmd+F',
  },
  items: [
    {
      product: 'docs',
      en: 'Cmd+F (Ctrl+F on Windows) on a page opens a find bar that highlights every match in the title and the text and shows how many there are. Enter and Shift+Enter, or Cmd+G and Shift+Cmd+G, go to the next and previous one. It ignores case and accents, so "cancion" finds "canción", and it also finds text inside closed toggles, which open when you get to it. Esc closes the bar and puts you back where you were writing.',
      es: 'Cmd+F (Ctrl+F en Windows) en una página abre una barra para buscar que resalta cada coincidencia en el título y el texto y muestra cuántas hay. Con Enter y Shift+Enter, o Cmd+G y Shift+Cmd+G, vas a la siguiente y a la anterior. No distingue mayúsculas ni tildes, así que "cancion" encuentra "canción", y también encuentra texto adentro de toggles cerrados, que se abren cuando llegás. Esc cierra la barra y te deja donde estabas escribiendo.',
      pt: 'Cmd+F (Ctrl+F no Windows) em uma página abre uma barra de busca que destaca cada ocorrência no título e no texto e mostra quantas são. Enter e Shift+Enter, ou Cmd+G e Shift+Cmd+G, vão para a próxima e a anterior. Não diferencia maiúsculas nem acentos, então "cancion" encontra "canción", e também encontra texto dentro de toggles fechados, que se abrem quando você chega nele. Esc fecha a barra e devolve você para onde estava escrevendo.',
    },
  ],
} satisfies ChangelogEntry;
