import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-13-0330-crm-export-readable',
  date: '2026-12-13',
  title: {
    en: 'CRM: export to Excel with the columns of your view',
    es: 'CRM: exportar a Excel con las columnas de la vista',
    pt: 'CRM: exportar para Excel com as colunas da visualização',
  },
  items: [
    {
      product: 'crm',
      en: 'Export view on the contacts, companies and deals lists now lets you pick CSV or Excel (.xlsx), and the file has the columns the table shows, in the same order, with the Record ID first. Owners, companies, pipelines, stages and contacts come by name, options such as lifecycle stage by their label, each custom property in its own column, and dates in your time zone. Settings › Import / Export downloads all contacts, companies, deals or activities the same way in Excel or CSV. JSON still has the ids and raw values for other systems.',
      es: 'Exportar vista en los listados de contactos, empresas y deals ahora deja elegir CSV o Excel (.xlsx), y el archivo trae las columnas que muestra la tabla, en el mismo orden, con el Record ID primero. Responsables, empresas, pipelines, etapas y contactos salen con su nombre, las opciones como la etapa del ciclo de vida con su nombre, cada propiedad propia en su columna y las fechas en tu zona horaria. Ajustes › Importar / Exportar baja todos los contactos, empresas, deals o actividades igual, en Excel o CSV. JSON sigue con los ids y los valores crudos para otros sistemas.',
      pt: 'Exportar visualização nas listas de contatos, empresas e negócios agora deixa escolher CSV ou Excel (.xlsx), e o arquivo traz as colunas que a tabela mostra, na mesma ordem, com o Record ID primeiro. Responsáveis, empresas, pipelines, etapas e contatos saem pelo nome, as opções como o estágio do ciclo de vida pelo nome, cada propriedade própria na sua coluna e as datas no seu fuso horário. Configurações › Importar / Exportar baixa todos os contatos, empresas, negócios ou atividades do mesmo jeito, em Excel ou CSV. JSON continua com os ids e os valores brutos para outros sistemas.',
    },
  ],
} satisfies ChangelogEntry;
