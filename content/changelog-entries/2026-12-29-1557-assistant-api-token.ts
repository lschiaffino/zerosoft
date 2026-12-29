import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-29-1557-assistant-api-token',
  date: '2026-12-29',
  title: {
    en: 'Assistant: create an API token from the chat, safely',
    es: 'Asistente: creá un token de API desde la charla, con seguridad',
    pt: 'Assistente: crie um token de API pela conversa, com segurança',
  },
  items: [
    {
      product: 'platform',
      en: 'Ask the assistant for an API token (for example "give me an Inbox token for my agent") and it prepares a card: the name, the apps it reaches, read only unless you tick Allow changes, and when it expires (90 days unless you pick 7, 30 or 365). Nothing is created until you press Create token. The token is shown once on the card, with a Copy button, and goes straight from the server to your browser: it is not saved in the chat and the assistant never sees it. It follows the same rules as a key made in Settings › API: it acts as you, only in apps you have, it is listed there with its expiry, and you revoke it there.',
      es: 'Pedile al asistente un token de API (por ejemplo "dame un token de Inbox para mi agente") y arma una tarjeta: el nombre, las apps a las que llega, solo lectura salvo que tildes Permitir cambios, y cuándo vence (90 días salvo que elijas 7, 30 o 365). No se crea nada hasta que apretás Crear token. El token se muestra una sola vez en la tarjeta, con un botón Copiar, y va directo del servidor a tu navegador: no queda guardado en la charla y el asistente nunca lo ve. Sigue las mismas reglas que una key creada en Ajustes › API: actúa como vos, solo en apps que tenés, queda en esa lista con su vencimiento y se revoca ahí.',
      pt: 'Peça ao assistente um token de API (por exemplo "me dê um token do Inbox para o meu agente") e ele prepara um cartão: o nome, os apps que alcança, somente leitura a menos que você marque Permitir alterações, e quando expira (90 dias, ou 7, 30 ou 365 se você escolher). Nada é criado até você clicar em Criar token. O token é mostrado uma única vez no cartão, com um botão Copiar, e vai direto do servidor para o seu navegador: não fica salvo na conversa e o assistente nunca o vê. Segue as mesmas regras de uma key criada em Configurações › API: age como você, só em apps que você tem, fica nessa lista com a validade e é revogado ali.',
    },
    {
      product: 'platform',
      en: 'If the assistant read content written by other people in the same request (a chat, a record, a file), it does not offer a token: you ask again in a new message. If the chat read such content earlier, the card says so before you create anything.',
      es: 'Si el asistente leyó contenido escrito por otras personas en el mismo pedido (un chat, un registro, un archivo), no ofrece un token: lo pedís de nuevo en otro mensaje. Si la charla leyó contenido así antes, la tarjeta lo avisa antes de que crees nada.',
      pt: 'Se o assistente leu conteúdo escrito por outras pessoas no mesmo pedido (uma conversa, um registro, um arquivo), ele não oferece um token: você pede de novo em outra mensagem. Se a conversa leu conteúdo assim antes, o cartão avisa antes de você criar qualquer coisa.',
    },
    {
      product: 'platform',
      en: 'API keys can now expire. Settings › API shows when each one expires, and an expired key stops working like a revoked one. Keys you create in Settings still have no expiry.',
      es: 'Las API keys ahora pueden vencer. Ajustes › API muestra cuándo vence cada una, y una key vencida deja de funcionar igual que una revocada. Las keys que creás en Ajustes siguen sin vencimiento.',
      pt: 'As API keys agora podem expirar. Configurações › API mostra quando cada uma expira, e uma key expirada para de funcionar como uma revogada. As keys criadas em Configurações continuam sem validade.',
    },
  ],
} satisfies ChangelogEntry;
