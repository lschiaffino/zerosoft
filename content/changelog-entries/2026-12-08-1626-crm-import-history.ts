import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-08-crm-import-history',
  date: '2026-12-08',
  title: {
    en: 'CRM: import history with an error file and undo',
    es: 'CRM: historial de importaciones con archivo de errores y deshacer',
    pt: 'CRM: histórico de importações com arquivo de erros e desfazer',
  },
  items: [
    {
      product: 'crm',
      en: 'CRM settings › Import now lists past CSV imports, like the imports page in HubSpot: object, file, who ran it, when, and how many records were created, updated, skipped or had errors. Download errors gives a CSV with the original rows that failed or came in with warnings, plus the row number and the reason, so you can fix them and import again. Undo import moves the contacts, companies and deals the import created (also the companies and contacts it created to link them) to the recycle bin, where you can restore them for 90 days; records it updated stay as they are. Admins see and undo every import; other people see and undo their own, and only the records they can see are deleted.',
      es: 'Ajustes del CRM › Importar ahora lista las importaciones CSV anteriores, como la página de importaciones de HubSpot: objeto, archivo, quién la hizo, cuándo y cuántos registros se crearon, actualizaron, omitieron o tuvieron errores. Bajar errores da un CSV con las filas originales que fallaron o entraron con avisos, más el número de fila y el motivo, para corregirlas e importarlas de nuevo. Deshacer importación manda a la papelera los contactos, empresas y deals que creó la importación (también las empresas y contactos que creó para asociarlos), y desde ahí se restauran durante 90 días; los registros que actualizó quedan como están. Los admins ven y deshacen todas las importaciones; el resto ve y deshace las suyas, y solo se borran los registros que puede ver.',
      pt: 'Configurações do CRM › Importar agora lista as importações CSV anteriores, como a página de importações do HubSpot: objeto, arquivo, quem fez, quando e quantos registros foram criados, atualizados, ignorados ou tiveram erros. Baixar erros gera um CSV com as linhas originais que falharam ou entraram com avisos, mais o número da linha e o motivo, para corrigir e importar de novo. Desfazer importação manda para a lixeira os contatos, empresas e negócios que a importação criou (também as empresas e contatos criados para associá-los), e dali dá para restaurar durante 90 dias; os registros que ela atualizou ficam como estão. Admins veem e desfazem todas as importações; as outras pessoas veem e desfazem as suas, e só são excluídos os registros que elas podem ver.',
    },
  ],
} satisfies ChangelogEntry;
