import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-12-0400-crm-preview-team-views',
  date: '2026-12-12',
  title: {
    en: 'CRM: a side preview for each team',
    es: 'CRM: una vista previa lateral para cada equipo',
    pt: 'CRM: uma prévia lateral para cada equipe',
  },
  items: [
    {
      product: 'crm',
      en: 'Each team view of the record page can now have its own side preview. In Settings › Data › Record preview, pick the view and change its properties and cards; people in that team see it when they open a record from a table or a board. Until you change something it uses the default preview, and "Reset to default" goes back to it. Properties hidden for someone still never show.',
      es: 'Cada vista de equipo de la ficha ahora puede tener su propia vista previa lateral. En Ajustes › Datos › Vista previa de registros elegí la vista y cambiá sus propiedades y tarjetas; quienes están en ese equipo la ven al abrir un registro desde una tabla o un board. Hasta que cambies algo usa la vista previa por defecto, y volver a lo de por defecto la deja como antes. Las propiedades ocultas para alguien siguen sin aparecer.',
      pt: 'Cada visão de equipe do registro agora pode ter sua própria prévia lateral. Em Configurações › Dados › Pré-visualização de registros, escolha a visão e mude suas propriedades e cartões; quem está nessa equipe a vê ao abrir um registro de uma tabela ou de um quadro. Até você mudar algo ela usa a prévia padrão, e voltar ao padrão a deixa como antes. Propriedades ocultas para alguém continuam sem aparecer.',
    },
  ],
} satisfies ChangelogEntry;
