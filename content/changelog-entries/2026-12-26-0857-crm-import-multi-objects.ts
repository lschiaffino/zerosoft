import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-26-0857-crm-import-multi-objects',
  date: '2026-12-26',
  title: {
    en: 'CRM: import contacts, companies and deals from one file',
    es: 'CRM: importar contactos, empresas y deals desde un mismo archivo',
    pt: 'CRM: importar contatos, empresas e negócios de um mesmo arquivo',
  },
  items: [
    {
      product: 'crm',
      en: 'In Settings › Import and export, choose "Several objects" and map each column to a contact, company or deal property. Each row creates or updates those records and associates them: the contact and the deal with the row\'s company, and the deal with the row\'s contact. Columns from HubSpot exports are mapped on their own.',
      es: 'En Ajustes › Importar y exportar, elegí "Varios objetos" y asigná cada columna a una propiedad de contacto, empresa o deal. Cada fila crea o actualiza esos registros y los asocia: el contacto y el deal con la empresa de la fila, y el deal con el contacto de la fila. Las columnas de los exports de HubSpot se asignan solas.',
      pt: 'Em Ajustes › Importar e exportar, escolha "Vários objetos" e associe cada coluna a uma propriedade de contato, empresa ou negócio. Cada linha cria ou atualiza esses registros e os associa: o contato e o negócio com a empresa da linha, e o negócio com o contato da linha. As colunas das exportações do HubSpot são associadas sozinhas.',
    },
    {
      product: 'crm',
      en: 'A company or deal that repeats across rows, like the contacts of one company, is imported once. The result shows what happened with each object, and each object is saved as its own import in the history, so it can be undone on its own.',
      es: 'Una empresa o un deal que se repiten en varias filas, como los contactos de una misma empresa, se importan una vez. El resultado muestra qué pasó con cada objeto, y cada objeto queda como su propio import en el historial, así se puede deshacer por separado.',
      pt: 'Uma empresa ou um negócio que se repetem em várias linhas, como os contatos de uma mesma empresa, são importados uma vez. O resultado mostra o que aconteceu com cada objeto, e cada objeto fica como sua própria importação no histórico, para poder ser desfeita separadamente.',
    },
  ],
} satisfies ChangelogEntry;
