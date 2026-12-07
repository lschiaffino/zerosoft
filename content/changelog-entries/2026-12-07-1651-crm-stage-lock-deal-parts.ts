import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-07-crm-stage-lock-deal-parts',
  date: '2026-12-07',
  title: {
    en: 'CRM: the stage edit limit covers line items, files and splits',
    es: 'CRM: el límite de edición por etapa cubre line items, archivos y splits',
    pt: 'CRM: o limite de edição por etapa cobre line items, arquivos e splits',
  },
  items: [
    {
      product: 'crm',
      en: 'When a pipeline limits who edits deals in some stages, people outside the list also cannot add, change or remove line items, upload or delete files, change splits, save playbook answers into the deal, or apply call follow-up suggestions to it. A playbook used only as a note is still logged. Owners and admins are not limited.',
      es: 'Cuando un pipeline limita quién edita deals en algunas etapas, quienes no están en la lista tampoco pueden sumar, cambiar ni quitar line items, subir ni borrar archivos, cambiar los splits, guardar respuestas de playbooks en el deal ni aplicarle sugerencias de seguimiento de llamadas. Un playbook usado solo como nota se registra igual. Owners y admins no tienen este límite.',
      pt: 'Quando um pipeline limita quem edita deals em algumas etapas, quem não está na lista também não pode adicionar, mudar nem remover line items, enviar nem apagar arquivos, mudar os splits, salvar respostas de playbooks no deal nem aplicar sugestões de acompanhamento de chamadas a ele. Um playbook usado só como nota é registrado mesmo assim. Owners e admins não têm esse limite.',
    },
  ],
} satisfies ChangelogEntry;
