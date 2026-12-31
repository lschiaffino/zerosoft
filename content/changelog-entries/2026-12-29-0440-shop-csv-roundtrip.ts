import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-29-0440-shop-csv-roundtrip',
  date: '2026-12-29',
  title: {
    en: 'Shop: a product CSV you exported imports back unchanged',
    es: 'Shop: el CSV de productos que exportaste vuelve a entrar igual',
    pt: 'Shop: o CSV de produtos que você exportou volta igual',
  },
  items: [
    {
      product: 'shop',
      en: 'The product export puts an apostrophe in front of values that start with =, +, - or @, so a spreadsheet does not read them as a formula. Importing that same file used to keep the apostrophe, so a title like "+1 Pack", a SKU like "-PK-15" or an option value like "+1.5" came back as "\'+1 Pack". The import now drops that apostrophe, and an apostrophe that is part of the text stays.',
      es: 'La exportación de productos pone un apóstrofo delante de los valores que empiezan con =, +, - o @, para que una planilla no los lea como fórmula. Al importar ese mismo archivo el apóstrofo quedaba, así que un título como "+1 Pack", un SKU como "-PK-15" o un valor de opción como "+1.5" volvían como "\'+1 Pack". Ahora la importación lo saca, y un apóstrofo que es parte del texto se queda.',
      pt: 'A exportação de produtos coloca um apóstrofo antes dos valores que começam com =, +, - ou @, para que uma planilha não os leia como fórmula. Ao importar esse mesmo arquivo o apóstrofo ficava, então um título como "+1 Pack", um SKU como "-PK-15" ou um valor de opção como "+1.5" voltavam como "\'+1 Pack". Agora a importação tira esse apóstrofo, e um apóstrofo que faz parte do texto continua.',
    },
  ],
} satisfies ChangelogEntry;
