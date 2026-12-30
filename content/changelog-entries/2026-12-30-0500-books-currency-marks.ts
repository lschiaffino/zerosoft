import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-30-books-currency-marks',
  date: '2026-12-30',
  title: {
    en: 'Books: amounts with a currency symbol',
    es: 'Books: importes con símbolo de moneda',
    pt: 'Books: valores com símbolo de moeda',
  },
  items: [
    {
      product: 'books',
      en: 'Bank statement imports and amounts typed in Books now accept a currency symbol or code next to the number, also after the minus sign: R$ 1.500,00, -$1.500,00, US$ 10.50, U$S, €, S/ and Bs. Before, those rows were rejected as an invalid amount.',
      es: 'Al importar un extracto bancario y al cargar importes en Books ahora se acepta el símbolo o el código de la moneda junto al número, también después del signo menos: R$ 1.500,00, -$1.500,00, US$ 10.50, U$S, €, S/ y Bs. Antes esas filas se rechazaban por importe inválido.',
      pt: 'Ao importar um extrato bancário e ao digitar valores no Books agora o símbolo ou o código da moeda junto ao número é aceito, também depois do sinal de menos: R$ 1.500,00, -$1.500,00, US$ 10.50, U$S, €, S/ e Bs. Antes essas linhas eram recusadas como valor inválido.',
    },
  ],
} satisfies ChangelogEntry;
