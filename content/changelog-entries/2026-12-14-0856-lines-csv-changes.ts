import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-14-0856-lines-csv-changes',
  date: '2026-12-14',
  title: {
    en: 'Lines: labels and properties from any spreadsheet, with a preview of what changes in each chat',
    es: 'Lines: etiquetas y propiedades desde cualquier planilla, con una vista previa de qué cambia en cada chat',
    pt: 'Lines: etiquetas e propriedades a partir de qualquer planilha, com uma prévia do que muda em cada conversa',
  },
  items: [
    {
      product: 'groups',
      en: "In Settings › Migrate, the contacts file now takes any sheet with your clients' phones: a Phone column (also WhatsApp, Mobile or Teléfono), labels, assignee and one column per custom property. The preview shows a table with each row, its chats and exactly what it would change (labels to add, property values, assignee, name), for chat files too. Labels a chat already has and values that are already the same are left out, and rows that change nothing are counted apart, so importing the same sheet again tells you nothing is left to do.",
      es: 'En Ajustes › Migrar, el archivo de contactos ahora acepta cualquier planilla con los teléfonos de tus clientes: una columna de teléfono (también WhatsApp, Celular o Teléfono), etiquetas, asignado y una columna por propiedad. La vista previa muestra una tabla con cada fila, sus chats y exactamente lo que cambiaría (etiquetas a sumar, valores de propiedades, asignado, nombre), también para los archivos de chats. Las etiquetas que el chat ya tiene y los valores que ya son iguales no aparecen, y las filas que no cambian nada se cuentan aparte, así que volver a importar la misma planilla te dice que no queda nada por hacer.',
      pt: 'Em Configurações › Migrar, o arquivo de contatos agora aceita qualquer planilha com os telefones dos seus clientes: uma coluna de telefone (também WhatsApp, Celular ou Telefone), etiquetas, responsável e uma coluna por propriedade. A prévia mostra uma tabela com cada linha, as conversas e exatamente o que mudaria (etiquetas a somar, valores de propriedades, responsável, nome), também para os arquivos de conversas. As etiquetas que a conversa já tem e os valores que já são iguais não aparecem, e as linhas que não mudam nada são contadas à parte, então importar a mesma planilha de novo avisa que não falta nada.',
    },
  ],
} satisfies ChangelogEntry;
