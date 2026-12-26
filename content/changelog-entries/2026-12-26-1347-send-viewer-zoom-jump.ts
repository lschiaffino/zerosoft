import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-26-1347-send-viewer-zoom-jump',
  date: '2026-12-26',
  title: {
    en: 'Send: zoom and jump to a page in the viewer',
    es: 'Send: zoom y saltar a una página en el visor',
    pt: 'Send: zoom e pular para uma página no visor',
  },
  items: [
    {
      product: 'send',
      en: 'Whoever opens a link can click the page number, type a page and press Enter to go there. Home and End go to the first and last page. On a computer, − and + zoom the pages from 50% to 200% (also with the - + and 0 keys), and the page being read stays in view. On a phone, zoom is still the pinch.',
      es: 'Quien abre un link puede tocar el número de página, escribir una y apretar Enter para ir ahí. Inicio y Fin van a la primera y a la última. En la computadora, − y + acercan o alejan las páginas de 50 % a 200 % (también con las teclas - + y 0), y la página que se lee queda a la vista. En el teléfono, el zoom sigue siendo con los dedos.',
      pt: 'Quem abre um link pode tocar no número da página, digitar uma e apertar Enter para ir até ela. Home e End vão para a primeira e a última. No computador, − e + aproximam ou afastam as páginas de 50% a 200% (também com as teclas - + e 0), e a página que está sendo lida continua à vista. No celular, o zoom continua sendo com os dedos.',
    },
  ],
} satisfies ChangelogEntry;
