import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-12-0335-crm-object-record-columns',
  date: '2026-12-12',
  title: {
    en: 'CRM: custom object records in three columns, arranged by admins',
    es: 'CRM: los registros de objetos propios en tres columnas, armados por los admins',
    pt: 'CRM: os registros de objetos personalizados em três colunas, organizados pelos admins',
  },
  items: [
    {
      product: 'crm',
      en: 'A record of a custom object now opens like a contact: properties on the left, Overview and Activities in the middle, and its contacts, companies and deals on the right. Each custom object appears in Settings › Data › Record page with its own default and team views, and a property hidden for someone never shows on their record.',
      es: 'Un registro de un objeto propio ahora se abre como un contacto: propiedades a la izquierda, Resumen y Actividades en el medio, y sus contactos, empresas y deals a la derecha. Cada objeto propio aparece en Ajustes › Datos › Ficha de registro con su vista por defecto y sus vistas de equipo, y una propiedad oculta para alguien nunca aparece en su ficha.',
      pt: 'Um registro de um objeto personalizado agora abre como um contato: propriedades à esquerda, Visão geral e Atividades no meio, e seus contatos, empresas e negócios à direita. Cada objeto personalizado aparece em Configurações › Dados › Página do registro com sua visualização padrão e suas visualizações de equipe, e uma propriedade oculta para alguém nunca aparece no seu registro.',
    },
  ],
} satisfies ChangelogEntry;
