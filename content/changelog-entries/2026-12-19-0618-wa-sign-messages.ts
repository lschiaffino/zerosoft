import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-19-0618-wa-sign-messages',
  date: '2026-12-19',
  title: {
    en: 'Lines and Inbox: sign your WhatsApp messages with your name',
    es: 'Lines e Inbox: firmá tus mensajes de WhatsApp con tu nombre',
    pt: 'Lines e Inbox: assine suas mensagens do WhatsApp com seu nome',
  },
  items: [
    {
      product: 'groups',
      en: 'Settings › Appearance › Display has a new option, Sign my messages. When it is on, what you send on WhatsApp goes out with your name in bold on the first line, so the customer knows who on the team is answering on a shared number. It covers texts, captions of files and scheduled messages; internal notes are not signed. Your first name is filled in when you turn it on, and you can change it there.',
      es: 'Ajustes › Apariencia › Visualización tiene una opción nueva, Firmar mis mensajes. Prendida, lo que mandás por WhatsApp sale con tu nombre en negrita en la primera línea, así el cliente sabe quién del equipo le responde en un número compartido. Vale para textos, pies de archivos y mensajes programados; las notas internas no se firman. Al prenderla se completa tu primer nombre, y lo podés cambiar ahí.',
      pt: 'Configurações › Aparência › Visualização tem uma opção nova, Assinar minhas mensagens. Ativada, o que você envia pelo WhatsApp sai com seu nome em negrito na primeira linha, assim o cliente sabe quem da equipe está respondendo em um número compartilhado. Vale para textos, legendas de arquivos e mensagens agendadas; as notas internas não são assinadas. Ao ativar, seu primeiro nome é preenchido, e você pode mudá-lo ali.',
    },
    {
      product: 'inbox',
      en: 'The same option in Inbox settings: it applies to WhatsApp chats in both apps.',
      es: 'La misma opción en los ajustes de Inbox: vale para los chats de WhatsApp de las dos apps.',
      pt: 'A mesma opção nas configurações do Inbox: vale para as conversas de WhatsApp dos dois apps.',
    },
  ],
} satisfies ChangelogEntry;
