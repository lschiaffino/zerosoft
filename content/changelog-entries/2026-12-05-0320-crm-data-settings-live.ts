import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-05-0320-crm-data-settings-live',
  date: '2026-12-05',
  title: {
    en: 'CRM: all of Settings › Data updates live',
    es: 'CRM: todo Ajustes › Datos se actualiza en vivo',
    pt: 'CRM: todo Configurações › Dados se atualiza ao vivo',
  },
  items: [
    {
      product: 'crm',
      en: 'With Settings › Data open, changes another admin makes to the create form, record previews, field permissions, association labels, tags and automatic lifecycle stages now show up without reloading, like property names and options already did.',
      es: 'Con Ajustes › Datos abierto, lo que otro admin cambia en el formulario de alta, las vistas previas, los permisos de campos, las etiquetas de asociación, los tags y el cambio automático de etapa ahora aparece sin recargar, como ya pasaba con los nombres y las opciones de las propiedades.',
      pt: 'Com Configurações › Dados aberto, o que outro admin muda no formulário de criação, nas pré-visualizações, nas permissões de campos, nos rótulos de associação, nas tags e na mudança automática de etapa agora aparece sem recarregar, como já acontecia com os nomes e as opções das propriedades.',
    },
  ],
} satisfies ChangelogEntry;
