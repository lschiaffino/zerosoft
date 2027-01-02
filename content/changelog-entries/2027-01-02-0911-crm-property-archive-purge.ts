import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-02-crm-property-archive-purge',
  date: '2027-01-02',
  title: {
    en: 'Archived properties are kept for 90 days',
    es: 'Las propiedades archivadas se guardan 90 días',
    pt: 'As propriedades arquivadas ficam guardadas por 90 dias',
  },
  items: [
    {
      product: 'crm',
      en: 'Like in HubSpot, a property in the archive of Settings › Data is deleted for good 90 days after it was archived. The archive shows that date next to each property, and you can still restore it or delete it sooner.',
      es: 'Como en HubSpot, una propiedad del archivo de Ajustes › Datos se borra definitivamente a los 90 días de archivarla. El archivo muestra esa fecha al lado de cada propiedad, y hasta entonces se puede restaurar o borrar antes.',
      pt: 'Como no HubSpot, uma propriedade no arquivo de Configurações › Dados é excluída de vez 90 dias depois de ser arquivada. O arquivo mostra essa data ao lado de cada propriedade, e até lá ela pode ser restaurada ou excluída antes.',
    },
  ],
} satisfies ChangelogEntry;
