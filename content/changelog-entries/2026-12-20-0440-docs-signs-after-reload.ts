import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-20-0440-docs-signs-after-reload',
  date: '2026-12-20',
  title: {
    en: 'Docs: <, > and & stay as you typed them after reloading, and the title shows at once',
    es: 'Docs: <, > y & quedan como los escribiste después de recargar, y el título aparece enseguida',
    pt: 'Docs: <, > e & ficam como você digitou depois de recarregar, e o título aparece na hora',
  },
  items: [
    {
      product: 'docs',
      en: 'A paragraph without bold, links or other formatting, and any code block, showed "&lt;", "&gt;" and "&amp;" in place of <, > and & when you opened the page again, so "a < b" read "a &lt; b" and an arrow function read "=&gt;". Editing anything on that page then saved the text that way. Docs now shows and keeps those characters as typed, also in Notes, which uses the same editor. The page title also shows as soon as the page opens; before, it read "Untitled page" in gray until the page finished loading, which on a phone could take a few seconds. Text that was already saved with "&lt;", "&gt;" or "&amp;" before this fix has to be corrected by hand.',
      es: 'Un párrafo sin negrita, links ni otro formato, y cualquier bloque de código, mostraban "&lt;", "&gt;" y "&amp;" en lugar de <, > y & al volver a abrir la página: "a < b" se leía "a &lt; b" y una función flecha, "=&gt;". Editar cualquier cosa de esa página guardaba el texto así. Docs ahora muestra y conserva esos caracteres como se escribieron, también en Notes, que usa el mismo editor. El título de la página también aparece apenas abre; antes decía "Página sin título" en gris hasta que la página terminaba de cargar, y en un teléfono podían ser unos segundos. El texto que ya quedó guardado con "&lt;", "&gt;" o "&amp;" antes de este arreglo hay que corregirlo a mano.',
      pt: 'Um parágrafo sem negrito, links ou outra formatação, e qualquer bloco de código, mostravam "&lt;", "&gt;" e "&amp;" no lugar de <, > e & ao abrir a página de novo: "a < b" aparecia como "a &lt; b" e uma função seta, "=&gt;". Editar qualquer coisa nessa página salvava o texto assim. O Docs agora mostra e mantém esses caracteres como foram digitados, também no Notes, que usa o mesmo editor. O título da página também aparece assim que ela abre; antes dizia "Página sem título" em cinza até a página terminar de carregar, e em um celular podiam ser alguns segundos. O texto que já ficou salvo com "&lt;", "&gt;" ou "&amp;" antes desta correção precisa ser corrigido à mão.',
    },
  ],
} satisfies ChangelogEntry;
