import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-21-1032-crm-workflow-branch-paths',
  date: '2026-12-21',
  title: {
    en: 'CRM: workflow branches with several paths',
    es: 'CRM: ramas de workflow con varios caminos',
    pt: 'CRM: ramos de workflow com vários caminhos',
  },
  items: [
    {
      product: 'crm',
      en: 'A branch in a workflow can now split into several branches instead of only Yes and No, like the branch on a property value in HubSpot. Pick a property of the record or its contact, company or deal and give each branch its own condition (is, contains, greater than, is empty and the rest), up to 20. Branches are checked in order and the record follows the first one that matches, or None met if no branch matches. Each action below says which branch it runs in. The branch taken is kept after a wait and shows in the action log of each enrollment.',
      es: 'Una rama de un workflow ahora se puede abrir en varias ramas en vez de solo Sí y No, como la rama por valor de propiedad de HubSpot. Elegís una propiedad del registro o de su contacto, empresa o deal y le das a cada rama su condición (es, contiene, mayor que, está vacía y las demás), hasta 20. Las ramas se revisan en orden y el registro sigue por la primera que se cumple, o por Ninguna se cumplió si no se cumple ninguna. Cada acción de abajo dice en qué rama corre. La rama tomada se mantiene después de una espera y aparece en el registro por acción de cada inscripción.',
      pt: 'Um ramo de um workflow agora pode se abrir em vários ramos em vez de só Sim e Não, como o ramo por valor de propriedade do HubSpot. Você escolhe uma propriedade do registro ou do seu contato, empresa ou negócio e dá a cada ramo sua condição (é, contém, maior que, está vazia e as demais), até 20. Os ramos são verificados em ordem e o registro segue pelo primeiro que é atendido, ou por Nenhum foi atendido se nenhum for. Cada ação abaixo diz em qual ramo roda. O ramo seguido se mantém depois de uma espera e aparece no registro por ação de cada inscrição.',
    },
  ],
} satisfies ChangelogEntry;
