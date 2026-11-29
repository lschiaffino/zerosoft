import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-28-2102-wa-group-settings',
  date: '2026-11-28',
  title: {
    en: 'Inbox and Lines: WhatsApp group settings with their notices',
    es: 'Inbox y Lines: ajustes del grupo de WhatsApp con sus avisos',
    pt: 'Inbox e Lines: configurações do grupo do WhatsApp com seus avisos',
  },
  items: [
    {
      product: 'inbox',
      en: 'The info of a WhatsApp group now has Group settings, like on WhatsApp: whether members can send messages, whether they can edit the group info, and disappearing messages. Click the group photo to upload a new one. Each change goes to WhatsApp and leaves the notice in the chat, such as "You changed this group\'s settings to allow only admins to send messages". If only admins can send messages and your number is not an admin, the message field is replaced by "Only admins can send messages", as on WhatsApp.',
      es: 'La info de un grupo de WhatsApp ahora tiene Ajustes del grupo, como en WhatsApp: si los miembros pueden mandar mensajes, si pueden editar la info del grupo y los mensajes temporales. Un clic en la foto del grupo sube una nueva. Cada cambio va a WhatsApp y deja el aviso en el chat, como "Cambiaste los ajustes del grupo para que solo los admins puedan mandar mensajes". Si solo los admins escriben y tu número no es admin, en lugar del campo de mensaje dice "Solo los admins pueden enviar mensajes", como en WhatsApp.',
      pt: 'Os dados de um grupo do WhatsApp agora têm Configurações do grupo, como no WhatsApp: se os membros podem enviar mensagens, se podem editar os dados do grupo e as mensagens temporárias. Um clique na foto do grupo envia uma nova. Cada mudança vai para o WhatsApp e deixa o aviso na conversa, como "Você mudou as configurações do grupo para que só admins possam enviar mensagens". Se só admins enviam mensagens e o seu número não é admin, no lugar do campo de mensagem aparece "Somente admins podem enviar mensagens", como no WhatsApp.',
    },
    {
      product: 'groups',
      en: 'Changing who sends messages, who edits the info, disappearing messages or the photo of a group now leaves the notice in the chat, and the same changes made on the phone show up too. If the line is not an admin of the group, the admin settings show disabled with the reason, and when only admins can send messages the message field is replaced by "Only admins can send messages" (internal notes still work).',
      es: 'Cambiar quién escribe, quién edita la info, los mensajes temporales o la foto de un grupo ahora deja el aviso en el chat, y los mismos cambios hechos en el teléfono también aparecen. Si la línea no es admin del grupo, los ajustes de admin se ven deshabilitados con el motivo, y cuando solo los admins escriben, en lugar del campo de mensaje dice "Solo los admins pueden enviar mensajes" (las notas internas siguen).',
      pt: 'Mudar quem envia mensagens, quem edita os dados, as mensagens temporárias ou a foto de um grupo agora deixa o aviso na conversa, e as mesmas mudanças feitas no celular também aparecem. Se a linha não é admin do grupo, as configurações de admin aparecem desabilitadas com o motivo, e quando só admins enviam mensagens, no lugar do campo de mensagem aparece "Somente admins podem enviar mensagens" (as notas internas continuam).',
    },
  ],
} satisfies ChangelogEntry;
