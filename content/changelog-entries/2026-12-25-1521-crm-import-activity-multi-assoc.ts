import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-1521-crm-import-activity-multi-assoc',
  date: '2026-12-25',
  title: {
    en: 'CRM: imported activities keep all their contacts, companies and deals',
    es: 'CRM: las actividades importadas conservan todos sus contactos, empresas y deals',
    pt: 'CRM: as atividades importadas mantêm todos os seus contatos, empresas e negócios',
  },
  items: [
    {
      product: 'crm',
      en: 'When you import notes, calls, meetings, tasks or emails from a CSV or Excel file, a cell can now name several records: record IDs or emails separated by ";" or ",", and company or deal names separated by ";". The HubSpot activity export columns Associated Contact IDs, Associated Company IDs and Associated Deal IDs are recognised on their own. The first record of each kind is the main one and the rest are associated too, so a call with three contacts shows up on the timeline of all three.',
      es: 'Al importar notas, llamadas, reuniones, tareas o emails desde un CSV o un Excel, una celda ahora puede nombrar varios registros: Record IDs o emails separados por ";" o ",", y nombres de empresas o deals separados por ";". Las columnas Associated Contact IDs, Associated Company IDs y Associated Deal IDs del export de actividades de HubSpot se reconocen solas. El primer registro de cada tipo es el principal y los demás también quedan asociados, así una llamada con tres contactos aparece en el timeline de los tres.',
      pt: 'Ao importar notas, ligações, reuniões, tarefas ou emails de um CSV ou Excel, uma célula agora pode citar vários registros: Record IDs ou emails separados por ";" ou ",", e nomes de empresas ou negócios separados por ";". As colunas Associated Contact IDs, Associated Company IDs e Associated Deal IDs do export de atividades do HubSpot são reconhecidas sozinhas. O primeiro registro de cada tipo é o principal e os demais também ficam associados, assim uma ligação com três contatos aparece na timeline dos três.',
    },
  ],
} satisfies ChangelogEntry;
