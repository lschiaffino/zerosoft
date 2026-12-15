import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-15-1843-lines-personal-line-move',
  date: '2026-12-15',
  title: {
    en: 'Lines: move a line from your personal space to your workspace',
    es: 'Lines: pasá una línea de tu espacio personal a tu workspace',
    pt: 'Lines: passe uma linha do seu espaço pessoal para o seu workspace',
  },
  items: [
    {
      product: 'groups',
      en: 'If you connected a line in your personal space, Settings › Numbers lists it and you can move it to the workspace with its chats and messages. It stays yours and restricted, so your team sees its chats once you or an admin open it. Labels, folders, CRM and HubSpot links and AI agents from your personal space stay behind, and its scheduled broadcasts and recurring messages stop. The move shows in the Lines activity log.',
      es: 'Si conectaste una línea en tu espacio personal, Ajustes › Números te la muestra y la podés pasar al workspace con sus chats y mensajes. Sigue siendo tuya y queda restringida: tu equipo ve sus chats cuando vos o un admin la abren. Las etiquetas, carpetas, vínculos con el CRM y HubSpot y los agentes de IA de tu espacio personal quedan ahí, y sus difusiones programadas y mensajes recurrentes se frenan. El pase queda en el registro de actividad de Lines.',
      pt: 'Se você conectou uma linha no seu espaço pessoal, Configurações › Números mostra essa linha e você pode passá-la para o workspace com os chats e mensagens. Ela continua sendo sua e fica restrita: sua equipe vê os chats quando você ou um admin abrirem. Etiquetas, pastas, vínculos com o CRM e o HubSpot e os agentes de IA do seu espaço pessoal ficam lá, e as transmissões agendadas e mensagens recorrentes param. A passagem fica no registro de atividade do Lines.',
    },
    {
      product: 'inbox',
      en: 'Inbox is personal and does not change: your WhatsApp and email accounts in Inbox stay with you in every workspace.',
      es: 'Inbox es personal y no cambia: tus cuentas de WhatsApp y correo de Inbox siguen con vos en cualquier workspace.',
      pt: 'O Inbox é pessoal e não muda: suas contas de WhatsApp e e-mail do Inbox continuam com você em qualquer workspace.',
    },
  ],
} satisfies ChangelogEntry;
