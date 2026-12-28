import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-07-crm-pipeline-stage-edit-access',
  date: '2026-12-07',
  title: {
    en: 'CRM: limit who edits deals in some stages',
    es: 'CRM: limitá quién edita deals en algunas etapas',
    pt: 'CRM: limite quem edita deals em algumas etapas',
  },
  items: [
    {
      product: 'crm',
      en: 'A fourth pipeline rule in CRM Settings › Sales, like HubSpot\'s stage edit permissions: choose stages and the people who can edit deals in them. Everyone else still sees those deals but cannot edit, move or delete them, change them in bulk, or move another deal into those stages; the deal page says why and the board explains a blocked move. Owners and admins, workflows, the API and imports are not limited. One list of people covers all the chosen stages.',
      es: 'Una cuarta regla de pipeline en Ajustes del CRM › Ventas, como los permisos de edición por etapa de HubSpot: elegí etapas y las personas que pueden editar deals en ellas. Los demás siguen viendo esos deals pero no pueden editarlos, moverlos ni borrarlos, cambiarlos en masa ni llevar otro deal a esas etapas; la ficha del deal dice por qué y el board explica un movimiento bloqueado. Owners y admins, los workflows, la API y las importaciones no tienen este límite. Una sola lista de personas vale para todas las etapas elegidas.',
      pt: 'Uma quarta regra de pipeline em Configurações do CRM › Vendas, como as permissões de edição por etapa do HubSpot: escolha etapas e as pessoas que podem editar deals nelas. Os demais continuam vendo esses deals mas não podem editá-los, movê-los nem apagá-los, mudá-los em massa nem levar outro deal para essas etapas; a página do deal diz por quê e o quadro explica um movimento bloqueado. Owners e admins, os workflows, a API e as importações não têm esse limite. Uma só lista de pessoas vale para todas as etapas escolhidas.',
    },
  ],
} satisfies ChangelogEntry;
