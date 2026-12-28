import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-30-1444-lines-mcp-all-schemas',
  date: '2026-11-30',
  title: {
    en: 'Lines in the MCP: exact fields for every action',
    es: 'Lines en el MCP: los campos exactos de todas las acciones',
    pt: 'Lines no MCP: os campos exatos de todas as ações',
  },
  items: [
    {
      product: 'groups',
      en: 'An AI client connected to the zerosoft MCP now sees the exact fields, with types, allowed values and limits, for every Lines action that creates or changes something: group settings and members, creating and joining groups, templates, routing rules, teams, line groups, saved lists, properties, the kanban, access and HubSpot links, translations and drafts, and the public API (messages, chats, members, groups, tickets, recurring messages and the HubSpot workflow send). Before, about half of them showed a mix of real and made-up fields.',
      es: 'Un cliente de IA conectado al MCP de zerosoft ahora ve los campos exactos, con sus tipos, valores posibles y límites, de todas las acciones de Lines que crean o cambian algo: ajustes y miembros de los grupos, crear y unirse a grupos, plantillas, reglas de asignación, equipos, grupos de líneas, listas guardadas, propiedades, el kanban, accesos y vínculos con HubSpot, traducciones y borradores, y la API pública (mensajes, chats, miembros, grupos, tickets, mensajes recurrentes y el envío desde un workflow de HubSpot). Antes, más o menos la mitad mostraba campos reales mezclados con otros que no existen.',
      pt: 'Um cliente de IA conectado ao MCP do zerosoft agora vê os campos exatos, com tipos, valores possíveis e limites, de todas as ações do Lines que criam ou mudam algo: configurações e membros dos grupos, criar e entrar em grupos, modelos, regras de atribuição, equipes, grupos de linhas, listas salvas, propriedades, o kanban, acessos e vínculos com o HubSpot, traduções e rascunhos, e a API pública (mensagens, conversas, membros, grupos, tickets, mensagens recorrentes e o envio a partir de um workflow do HubSpot). Antes, mais ou menos metade mostrava campos reais misturados com outros que não existem.',
    },
  ],
} satisfies ChangelogEntry;
