import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-22-1807-input-patterns',
  date: '2026-12-22',
  title: {
    en: 'Handles and codes are checked as you type again',
    es: 'Los handles y códigos se vuelven a revisar mientras escribís',
    pt: 'Handles e códigos voltam a ser verificados enquanto você digita',
  },
  items: [
    {
      product: 'hiring',
      en: 'The browser ignored the format check on four fields: the jobs page handle in Hiring, the store handle and discount codes in Shop, and the workspace address in Settings. A wrong value only failed after saving. Now the field marks it right away, for example a handle that starts with a hyphen.',
      es: 'El navegador ignoraba el control de formato en cuatro campos: el handle de la página de empleos en Hiring, el handle de la tienda y los códigos de descuento en Shop, y la dirección del workspace en Configuración. Un valor mal escrito fallaba recién al guardar. Ahora el campo lo marca enseguida, por ejemplo un handle que empieza con guion.',
      pt: 'O navegador ignorava a verificação de formato em quatro campos: o handle da página de vagas no Hiring, o handle da loja e os códigos de desconto no Shop, e o endereço do workspace em Configurações. Um valor errado só falhava ao salvar. Agora o campo marca na hora, por exemplo um handle que começa com hífen.',
    },
  ],
} satisfies ChangelogEntry;
