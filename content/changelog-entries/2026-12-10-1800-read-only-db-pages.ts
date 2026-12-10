import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-10-1800-read-only-db-pages',
  date: '2026-12-10',
  title: {
    en: 'The app opens even when the database is read-only',
    es: 'La app abre aunque la base esté en solo lectura',
    pt: 'O app abre mesmo com o banco em modo somente leitura',
  },
  items: [
    {
      product: 'platform',
      en: 'If the database stops accepting writes for a while, pages no longer fail with a server error: you can still open the app and read your data. Saving changes waits until writes are back.',
      es: 'Si la base deja de aceptar escrituras por un rato, las páginas ya no fallan con un error del servidor: podés abrir la app y leer tus datos igual. Guardar cambios espera a que vuelvan las escrituras.',
      pt: 'Se o banco deixar de aceitar gravações por um tempo, as páginas não falham mais com um erro do servidor: você ainda pode abrir o app e ler seus dados. Salvar alterações espera até as gravações voltarem.',
    },
  ],
} satisfies ChangelogEntry;
