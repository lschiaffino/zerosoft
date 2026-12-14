import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-14-2015-lines-line-two-workspaces',
  date: '2026-12-14',
  title: {
    en: 'Lines: one WhatsApp number, one live connection, even across workspaces',
    es: 'Lines: un número de WhatsApp, una conexión viva, también entre workspaces',
    pt: 'Lines: um número de WhatsApp, uma conexão ativa, também entre workspaces',
  },
  items: [
    {
      product: 'groups',
      en: 'When you link a number that is already connected in another workspace you belong to, the QR dialog asks which one to keep: move the line here, or keep it where it is and delete the new copy. A disconnected copy no longer only asks you to scan the QR again: its notice says the number is connected in that workspace (or "another workspace" if you are not part of it) and offers to move it here. The disconnected-line notice above the chat list is now two short lines and names the line with its last digits. Chats imported without their messages show the time and text of their last message instead of the import date.',
      es: 'Si vinculás un número que ya está conectado en otro workspace del que sos parte, el diálogo del QR pregunta con cuál quedarte: traer la línea acá, o dejarla donde está y borrar la copia nueva. Una copia desconectada ya no solo pide escanear el QR de nuevo: el aviso dice que el número está conectado en ese workspace (o "en otro workspace" si no sos parte) y ofrece traerla acá. El aviso de línea desconectada arriba de la lista ahora entra en dos renglones y nombra la línea con sus últimos dígitos. Los chats importados sin sus mensajes muestran la hora y el texto del último mensaje en vez de la fecha de la importación.',
      pt: 'Se você vincular um número que já está conectado em outro workspace do qual faz parte, o diálogo do QR pergunta com qual ficar: trazer a linha para cá, ou deixá-la onde está e apagar a cópia nova. Uma cópia desconectada não pede mais só para escanear o QR de novo: o aviso diz que o número está conectado nesse workspace (ou "em outro workspace" se você não faz parte) e oferece trazê-la para cá. O aviso de linha desconectada acima da lista agora cabe em duas linhas e nomeia a linha com os últimos dígitos. As conversas importadas sem as mensagens mostram a hora e o texto da última mensagem em vez da data da importação.',
    },
  ],
} satisfies ChangelogEntry;
