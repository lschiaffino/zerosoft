import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-wa-undo-send',
  date: '2026-11-29',
  title: {
    en: 'Lines and Inbox: undo send',
    es: 'Lines e Inbox: deshacer envío',
    pt: 'Lines e Inbox: desfazer envio',
  },
  items: [
    {
      product: 'groups',
      en: 'Turn on Undo send in Settings › Display and pick 5, 10, 20 or 30 seconds. After you press send, the message shows in the chat and waits: a bar above the field counts down with Undo, which puts the text back in the field without sending anything, and Send now. Ctrl or ⌘+Z with the field empty undoes too. It is off by default, applies to you only, and is the same setting in Lines and Inbox. Files, voice notes and stickers still send right away.',
      es: 'Prendé Deshacer envío en Ajustes › Visualización y elegí 5, 10, 20 o 30 segundos. Después de apretar enviar, el mensaje aparece en el chat y espera: una barra arriba del campo cuenta los segundos con Deshacer, que devuelve el texto al campo sin mandar nada, y Enviar ya. Ctrl o ⌘+Z con el campo vacío también deshace. Viene apagado, vale solo para vos y es el mismo ajuste en Lines e Inbox. Archivos, notas de voz y stickers siguen saliendo al instante.',
      pt: 'Ligue Desfazer envio em Configurações › Exibição e escolha 5, 10, 20 ou 30 segundos. Depois de apertar enviar, a mensagem aparece na conversa e espera: uma barra acima do campo conta os segundos com Desfazer, que devolve o texto para o campo sem enviar nada, e Enviar agora. Ctrl ou ⌘+Z com o campo vazio também desfaz. Vem desligado, vale só para você e é o mesmo ajuste no Lines e no Inbox. Arquivos, notas de voz e figurinhas continuam saindo na hora.',
    },
    {
      product: 'inbox',
      en: 'Undo send also works for emails and WhatsApp replies in Inbox: they wait with the text in the field, and Undo leaves everything as it was.',
      es: 'Deshacer envío también vale para los correos y las respuestas de WhatsApp en Inbox: esperan con el texto en el campo, y Deshacer deja todo como estaba.',
      pt: 'Desfazer envio também vale para e-mails e respostas de WhatsApp no Inbox: eles esperam com o texto no campo, e Desfazer deixa tudo como estava.',
    },
  ],
} satisfies ChangelogEntry;
