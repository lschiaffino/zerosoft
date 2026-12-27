import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-21-0005-track-linear-import-templates',
  date: '2026-12-21',
  title: {
    en: 'Track: the Linear import brings your issue templates',
    es: 'Track: el import de Linear trae tus plantillas de issue',
    pt: 'Track: a importação do Linear traz seus templates de issue',
  },
  items: [
    {
      product: 'track',
      en: 'Importing from Linear now brings your issue templates with their sub-issues. A team template lands in that team and a workspace template in every imported team, with its title, description, status, priority, estimate, assignee and labels. The preview shows how many there are. Importing again updates a template only when it changed in Linear after its last edit in Track, and never duplicates it.',
      es: 'Importar desde Linear ahora trae tus plantillas de issue con sus sub-issues. Una plantilla de team queda en ese team y una del workspace en cada team importado, con su título, descripción, estado, prioridad, estimación, asignado y labels. La vista previa muestra cuántas hay. Volver a importar actualiza una plantilla solo si cambió en Linear después de su última edición en Track, y nunca la duplica.',
      pt: 'Importar do Linear agora traz seus templates de issue com os sub-issues. Um template de team fica nesse team e um do workspace em cada team importado, com título, descrição, status, prioridade, estimativa, responsável e labels. A prévia mostra quantos são. Importar de novo atualiza um template só quando ele mudou no Linear depois da última edição no Track, e nunca o duplica.',
    },
  ],
} satisfies ChangelogEntry;
