import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-30-1700-board-open-file',
  date: '2026-11-30',
  title: {
    en: 'Board: Open checks the file and asks before replacing',
    es: 'Board: Abrir revisa el archivo y pregunta antes de reemplazar',
    pt: 'Board: Abrir verifica o arquivo e pergunta antes de substituir',
  },
  items: [
    {
      product: 'board',
      en: 'Open in the board menu (and ⌘O or Ctrl+O) now works like dropping a file: embedded web pages, generated HTML frames and links that aren\'t web links are left out. If the board already has something on it, you confirm before it is replaced, and a file that isn\'t a board or a shape library shows a clear message instead.',
      es: 'Abrir en el menú de la pizarra (y ⌘O o Ctrl+O) ahora funciona como soltar un archivo: las páginas web embebidas, los marcos de HTML generado y los links que no son links web quedan afuera. Si la pizarra ya tiene algo, confirmás antes de que se reemplace, y un archivo que no es una pizarra ni una biblioteca de formas muestra un aviso claro.',
      pt: 'Abrir no menu do quadro (e ⌘O ou Ctrl+O) agora funciona como soltar um arquivo: páginas web incorporadas, quadros de HTML gerado e links que não são links web ficam de fora. Se o quadro já tem algo, você confirma antes que seja substituído, e um arquivo que não é um quadro nem uma biblioteca de formas mostra um aviso claro.',
    },
  ],
} satisfies ChangelogEntry;
