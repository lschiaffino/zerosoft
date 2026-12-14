import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-14-0949-folders-from-spreadsheet',
  date: '2026-12-14',
  title: {
    en: 'Inbox and Lines: folders from a spreadsheet with the assistant',
    es: 'Inbox y Lines: carpetas desde una planilla con el asistente',
    pt: 'Inbox e Lines: pastas a partir de uma planilha com o assistente',
  },
  items: [
    {
      product: 'inbox',
      en: 'Besides a JSON, the assistant (⌘J) now reads a spreadsheet to create your folders and put chats in them: attach a .csv or .tsv, or paste cells copied from Excel or Google Sheets. It needs a Folder column (a Subfolder column or "Clients/VIP" paths make subfolders; several folders in one cell go separated by commas) and a column that says which chat: name, phone, email or WhatsApp id. You get the same plan as with a JSON, with the chats it could not find, and nothing changes until you click Confirm.',
      es: 'Además de un JSON, el asistente (⌘J) ahora lee una planilla para crear tus carpetas y poner los chats: adjuntá un .csv o .tsv, o pegá celdas copiadas de Excel o Google Sheets. Necesita una columna Carpeta (una columna Subcarpeta o rutas "Clientes/VIP" arman subcarpetas; varias carpetas en una celda van separadas por comas) y una que diga qué chat: nombre, teléfono, email o id de WhatsApp. Ves el mismo plan que con un JSON, con los chats que no encontró, y nada cambia hasta que tocás Confirmar.',
      pt: 'Além de um JSON, o assistente (⌘J) agora lê uma planilha para criar suas pastas e colocar as conversas: anexe um .csv ou .tsv, ou cole células copiadas do Excel ou do Google Sheets. Precisa de uma coluna Pasta (uma coluna Subpasta ou caminhos "Clientes/VIP" criam subpastas; várias pastas numa célula vão separadas por vírgulas) e uma que diga qual conversa: nome, telefone, e-mail ou id do WhatsApp. Você vê o mesmo plano que com um JSON, com as conversas que ele não encontrou, e nada muda até você clicar em Confirmar.',
    },
    {
      product: 'groups',
      en: 'The same works in Lines for your own folders: ask the assistant to create the folders in Lines from the spreadsheet, only with the chats you can see.',
      es: 'Lo mismo funciona en Lines para tus carpetas: pedile al asistente que cree las carpetas en Lines desde la planilla, solo con los chats que ves.',
      pt: 'O mesmo funciona no Lines para as suas pastas: peça ao assistente para criar as pastas no Lines a partir da planilha, só com as conversas que você vê.',
    },
  ],
} satisfies ChangelogEntry;
