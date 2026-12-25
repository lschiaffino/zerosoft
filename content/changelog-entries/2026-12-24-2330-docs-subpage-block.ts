import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-24-2330-docs-subpage-block',
  date: '2026-12-24',
  title: {
    en: 'Docs: a subpage is now a block of its own inside the page',
    es: 'Docs: la subpágina ahora es un bloque propio dentro de la página',
    pt: 'Docs: a subpágina agora é um bloco próprio dentro da página',
  },
  items: [
    {
      product: 'docs',
      en: 'The /page command now leaves a subpage block: a row with the icon and the current title of the subpage, which you can drag, move up or down and open with a click or with Enter. Deleting the block does not delete the subpage, which stays listed at the end of the page. When you move a subpage to another page, its block leaves the old parent and the subpage shows in the list of the new one. Links to subpages you had already written in the text stay as they are.',
      es: 'El comando /página ahora deja un bloque de subpágina: una fila con el ícono y el título actual de la subpágina, que podés arrastrar, subir o bajar y abrir con un clic o con Enter. Borrar el bloque no borra la subpágina, que queda en la lista del final de la página. Cuando mudás una subpágina a otra página, su bloque se va de la madre vieja y la subpágina aparece en la lista de la nueva. Los links a subpágina que ya tenías escritos en el texto quedan como están.',
      pt: 'O comando /página agora deixa um bloco de subpágina: uma linha com o ícone e o título atual da subpágina, que você pode arrastar, subir ou descer e abrir com um clique ou com Enter. Apagar o bloco não apaga a subpágina, que continua na lista do fim da página. Quando você move uma subpágina para outra página, o bloco sai da página antiga e a subpágina aparece na lista da nova. Os links para subpáginas que você já tinha escrito no texto continuam como estão.',
    },
  ],
} satisfies ChangelogEntry;
