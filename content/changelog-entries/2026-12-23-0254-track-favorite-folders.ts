import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-23-0254-track-favorite-folders',
  date: '2026-12-23',
  title: {
    en: 'Track: folders in Favorites',
    es: 'Track: carpetas en Favoritos',
    pt: 'Track: pastas em Favoritos',
  },
  items: [
    {
      product: 'track',
      en: 'Favorites in the Track sidebar can now go in folders, as in Linear. Make one from the ⋯ menu of a favorite (Move to folder, New folder) or with the + next to Favorites, then name it. Drag a favorite onto a folder to put it inside, or use Move to folder; Alt and the arrows move it within its folder. A folder folds and shows how many favorites it holds. Renaming or deleting it is in its ⋯ menu, and deleting a folder keeps its favorites in Favorites. Right-click or Shift+F10 opens the same menus.',
      es: 'Los favoritos del sidebar de Track ahora pueden ir en carpetas, como en Linear. Se crea una desde el menú ⋯ de un favorito (Mover a carpeta, Carpeta nueva) o con el + al lado de Favoritos, y se le pone nombre. Arrastrar un favorito sobre una carpeta lo mete adentro, o se usa Mover a carpeta; Alt y las flechas lo mueven dentro de su carpeta. Una carpeta se pliega y muestra cuántos favoritos tiene. Renombrarla o borrarla está en su menú ⋯, y borrar una carpeta deja sus favoritos en Favoritos. Clic derecho o Shift+F10 abren los mismos menús.',
      pt: 'Os favoritos da barra lateral do Track agora podem ficar em pastas, como no Linear. Crie uma pelo menu ⋯ de um favorito (Mover para pasta, Nova pasta) ou com o + ao lado de Favoritos, e dê um nome. Arrastar um favorito sobre uma pasta o coloca dentro, ou use Mover para pasta; Alt e as setas o movem dentro da pasta. Uma pasta se recolhe e mostra quantos favoritos tem. Renomear ou excluir fica no menu ⋯ dela, e excluir uma pasta mantém os favoritos em Favoritos. Clique direito ou Shift+F10 abrem os mesmos menus.',
    },
  ],
} satisfies ChangelogEntry;
