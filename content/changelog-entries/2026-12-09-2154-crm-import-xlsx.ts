import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-09-crm-import-xlsx',
  date: '2026-12-09',
  title: {
    en: 'CRM: import Excel files',
    es: 'CRM: importar archivos de Excel',
    pt: 'CRM: importar arquivos do Excel',
  },
  items: [
    {
      product: 'crm',
      en: 'CRM settings › Import now takes Excel files (.xlsx) as well as CSV, like the import in HubSpot. If the file has several sheets, you pick the one to import. The first row is the column headers, and dates, numbers and TRUE/FALSE come in as Excel shows them: a date stays on the same day wherever you are. Blank rows are skipped. Formulas are not recalculated: the import takes the last value Excel saved. Column mapping, saved mappings, the import history, the error file and undo work the same as with a CSV. Old .xls files and files with a password have to be saved as .xlsx or CSV first; the import says so.',
      es: 'Ajustes del CRM › Importar ahora toma archivos de Excel (.xlsx) además de CSV, como el import de HubSpot. Si el archivo tiene varias hojas, elegís cuál importar. La primera fila son los encabezados de las columnas, y las fechas, los números y VERDADERO/FALSO entran como los muestra Excel: una fecha queda en el mismo día estés donde estés. Las filas en blanco se saltean. Las fórmulas no se recalculan: entra el último valor que guardó Excel. El mapeo de columnas, los mapeos guardados, el historial de importaciones, el archivo de errores y deshacer funcionan igual que con un CSV. Los .xls viejos y los archivos con contraseña hay que guardarlos antes como .xlsx o CSV; el import lo avisa.',
      pt: 'Configurações do CRM › Importar agora aceita arquivos do Excel (.xlsx) além de CSV, como a importação do HubSpot. Se o arquivo tem várias planilhas, você escolhe qual importar. A primeira linha são os cabeçalhos das colunas, e as datas, os números e VERDADEIRO/FALSO entram como o Excel mostra: uma data fica no mesmo dia onde quer que você esteja. Linhas em branco são ignoradas. As fórmulas não são recalculadas: entra o último valor que o Excel salvou. O mapeamento de colunas, os mapeamentos salvos, o histórico de importações, o arquivo de erros e desfazer funcionam igual a um CSV. Arquivos .xls antigos e arquivos com senha precisam ser salvos antes como .xlsx ou CSV; a importação avisa.',
    },
  ],
} satisfies ChangelogEntry;
