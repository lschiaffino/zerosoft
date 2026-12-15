import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-14-1750-assistant-knows-features',
  date: '2026-12-14',
  title: {
    en: 'Assistant: it knows every app, setting and import, even with typos',
    es: 'Asistente: conoce cada app, ajuste e importación, aunque escribas con errores',
    pt: 'Assistente: conhece cada app, ajuste e importação, mesmo com erros de digitação',
  },
  items: [
    {
      product: 'platform',
      en: 'Ask the assistant (⌘J) about a feature, a setting or a tool you are coming from, and it looks it up in the apps you can use before answering: what it does, where it is and a link to it. It reads the same settings and pages you see, so it stays up to date, and it understands misspellings like "persikope" for Periskope. On any app it also knows that app\'s settings sections.',
      es: 'Preguntale al asistente (⌘J) por una función, un ajuste o la herramienta de la que venís, y la busca en las apps que podés usar antes de contestar: qué hace, dónde está y un link. Lee los mismos ajustes y páginas que ves vos, así que no se desactualiza, y entiende errores de tipeo como "persikope" por Periskope. En cada app también conoce sus secciones de ajustes.',
      pt: 'Pergunte ao assistente (⌘J) sobre uma função, um ajuste ou a ferramenta de onde você vem, e ele procura nos apps que você pode usar antes de responder: o que faz, onde fica e um link. Ele lê os mesmos ajustes e páginas que você vê, então não fica desatualizado, e entende erros de digitação como "persikope" para Periskope. Em cada app ele também conhece as seções de ajustes.',
    },
    {
      product: 'groups',
      en: 'Asking about Periskope now points to Lines › Settings › Move from Periskope, with what it brings over: labels, assignees and properties of chats, tickets, private notes, quick replies and the full message history. Inbox imports from inbox-zero instead. Onboarding\'s "import now" for Periskope also opens that tab.',
      es: 'Preguntar por Periskope ahora lleva a Lines › Ajustes › Migrar de Periskope, con lo que trae: etiquetas, asignado y propiedades de los chats, tickets, notas privadas, respuestas rápidas y todo el historial de mensajes. Inbox, en cambio, importa desde inbox-zero. El "importar ahora" del onboarding para Periskope también abre esa pestaña.',
      pt: 'Perguntar sobre o Periskope agora leva a Lines › Ajustes › Migrar do Periskope, com o que ele traz: etiquetas, responsável e propriedades das conversas, tickets, notas privadas, respostas rápidas e todo o histórico de mensagens. O Inbox, por outro lado, importa do inbox-zero. O "importar agora" do onboarding para o Periskope também abre essa aba.',
    },
  ],
} satisfies ChangelogEntry;
