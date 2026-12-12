import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-12-0320-crm-lead-record-columns',
  date: '2026-12-12',
  title: {
    en: 'CRM: the lead record page in three columns, arranged by admins',
    es: 'CRM: la ficha del lead en tres columnas, armada por los admins',
    pt: 'CRM: o registro do lead em três colunas, organizado pelos admins',
  },
  items: [
    {
      product: 'crm',
      en: 'A lead now opens like a contact, company or deal: properties on the left, the stage with Overview and Activities in the middle, and its contact, company and deal on the right, with quick actions to log a note, a call, a task or a meeting. In Settings › Data › Record page, leads have their own default and team views: which cards go where, which are hidden, which properties About shows and which tab opens first.',
      es: 'Un lead ahora se abre como un contacto, una empresa o un deal: propiedades a la izquierda, la etapa con Resumen y Actividades en el medio, y su contacto, empresa y deal a la derecha, con acciones rápidas para registrar una nota, una llamada, una tarea o una reunión. En Ajustes › Datos › Ficha de registro, los leads tienen su vista por defecto y sus vistas de equipo: qué tarjetas van dónde, cuáles se ocultan, qué propiedades muestra Acerca de y qué pestaña abre primero.',
      pt: 'Um lead agora abre como um contato, uma empresa ou um negócio: propriedades à esquerda, a etapa com Visão geral e Atividades no meio, e seu contato, empresa e negócio à direita, com ações rápidas para registrar uma nota, uma ligação, uma tarefa ou uma reunião. Em Configurações › Dados › Página do registro, os leads têm sua visualização padrão e suas visualizações de equipe: quais cartões vão onde, quais ficam ocultos, quais propriedades Sobre mostra e qual aba abre primeiro.',
    },
  ],
} satisfies ChangelogEntry;
