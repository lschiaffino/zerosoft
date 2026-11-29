import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-1110-lines-mcp-schemas',
  date: '2026-11-29',
  title: {
    en: 'Lines in the MCP: exact fields for the most used actions',
    es: 'Lines en el MCP: los campos exactos de las acciones más usadas',
    pt: 'Lines no MCP: os campos exatos das ações mais usadas',
  },
  items: [
    {
      product: 'groups',
      en: 'An AI client connected to the zerosoft MCP now sees the exact fields, with types and allowed values, to send a message or a note, change a chat, act on a message, act on several chats, create and update tickets, tasks, labels, quick replies and folders, and set up sends to many chats and recurring messages in Lines. Before, it saw a mix of real and made-up fields and had to guess.',
      es: 'Un cliente de IA conectado al MCP de zerosoft ahora ve los campos exactos, con sus tipos y valores posibles, para mandar un mensaje o una nota, cambiar un chat, actuar sobre un mensaje, actuar sobre varios chats, crear y cambiar tickets, tareas, etiquetas, respuestas rápidas y carpetas, y armar envíos a varios chats y mensajes recurrentes en Lines. Antes veía campos reales mezclados con otros que no existen y tenía que adivinar.',
      pt: 'Um cliente de IA conectado ao MCP do zerosoft agora vê os campos exatos, com tipos e valores possíveis, para enviar uma mensagem ou nota, mudar uma conversa, agir sobre uma mensagem, agir sobre várias conversas, criar e mudar tickets, tarefas, etiquetas, respostas rápidas e pastas, e montar envios para várias conversas e mensagens recorrentes no Lines. Antes via campos reais misturados com outros que não existem e precisava adivinhar.',
    },
  ],
} satisfies ChangelogEntry;
