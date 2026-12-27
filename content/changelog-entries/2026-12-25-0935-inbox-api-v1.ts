import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-0935-inbox-api-v1',
  date: '2026-12-25',
  title: {
    en: 'Inbox: your threads in the public API',
    es: 'Inbox: tus hilos en la API pública',
    pt: 'Inbox: suas conversas na API pública',
  },
  items: [
    {
      product: 'inbox',
      en: 'A script or an agent can now read and triage your Inbox with an API key: list threads and chats by view, folder or search, read one with its messages, and mark it done, read, pinned, archived or snoozed. Inbox stays personal: a key only sees the inbox of the person who created it, and needs the new inbox:read or inbox:write scope.',
      es: 'Un script o un agente ahora puede leer y ordenar tu Inbox con una API key: listar hilos y chats por vista, carpeta o búsqueda, leer uno con sus mensajes, y marcarlo hecho, leído, fijado, archivado o pospuesto. El Inbox sigue siendo personal: una key solo ve la bandeja de quien la creó, y necesita el scope nuevo inbox:read o inbox:write.',
      pt: 'Um script ou um agente agora pode ler e organizar seu Inbox com uma chave de API: listar conversas por visão, pasta ou busca, ler uma com as mensagens, e marcá-la como feita, lida, fixada, arquivada ou adiada. O Inbox continua pessoal: uma chave só vê a caixa de quem a criou, e precisa do escopo novo inbox:read ou inbox:write.',
    },
  ],
} satisfies ChangelogEntry;
