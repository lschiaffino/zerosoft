import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-05-1000-lines-admin-number-controls',
  date: '2026-12-05',
  title: {
    en: 'Lines: a Lines admin sees only what they can do on other people’s lines',
    es: 'Lines: quien administra Lines ve solo lo que puede hacer en las líneas de otros',
    pt: 'Lines: quem administra o Lines vê só o que pode fazer nas linhas dos outros',
  },
  items: [
    {
      product: 'groups',
      en: 'In Settings › Numbers, someone with "Administers Lines" who is not a workspace admin now sees, on a line that belongs to someone else, only what they can do there: the color, Sync groups and Rename (just the name). Connecting it (the QR), disconnecting it, importing history, choosing who sees it, its server and deleting it are hidden, with a note that its owner or a workspace admin does that. Before, those buttons showed and then failed.',
      es: 'En Ajustes › Números, quien tiene "Administra Lines" sin ser admin del workspace ahora ve, en una línea que es de otra persona, solo lo que puede hacer ahí: el color, Traer grupos y Cambiar nombre (solo el nombre). Conectarla (el QR), desconectarla, importar el historial, elegir quién la ve, su servidor y borrarla quedan ocultos, con un aviso de que eso lo hace su dueño o un admin del workspace. Antes esos botones aparecían y después fallaban.',
      pt: 'Em Configurações › Números, quem tem "Administra o Lines" sem ser admin do workspace agora vê, numa linha que é de outra pessoa, só o que pode fazer ali: a cor, Trazer grupos e Renomear (só o nome). Conectar (o QR), desconectar, importar o histórico, escolher quem vê, o servidor e excluir ficam ocultos, com um aviso de que isso cabe ao dono ou a um admin do workspace. Antes esses botões apareciam e depois falhavam.',
    },
  ],
} satisfies ChangelogEntry;
