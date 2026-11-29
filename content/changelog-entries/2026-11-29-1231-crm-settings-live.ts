import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-1231-crm-settings-live',
  date: '2026-11-29',
  title: {
    en: 'CRM: Settings › Data stays up to date for every admin',
    es: 'CRM: Ajustes › Datos al día para todos los admins',
    pt: 'CRM: Ajustes › Dados em dia para todos os admins',
  },
  items: [
    {
      product: 'crm',
      en: 'When an admin renames a property or an option, or creates, changes or deletes a custom property, another admin with Settings › Data open sees it within seconds, without reloading. New and changed custom properties also reach tables and records that are already open, and a property hidden from someone never refreshes their page.',
      es: 'Cuando un admin renombra una propiedad o una opción, o crea, cambia o borra una propiedad propia, otro admin con Ajustes › Datos abierto lo ve en segundos, sin recargar. Las propiedades propias nuevas o cambiadas también llegan a las tablas y fichas ya abiertas, y una propiedad oculta para alguien nunca le recarga la página.',
      pt: 'Quando um admin renomeia uma propriedade ou uma opção, ou cria, altera ou exclui uma propriedade personalizada, outro admin com Ajustes › Dados aberto vê em segundos, sem recarregar. Propriedades personalizadas novas ou alteradas também chegam às tabelas e registros já abertos, e uma propriedade oculta para alguém nunca recarrega a página dessa pessoa.',
    },
  ],
} satisfies ChangelogEntry;
