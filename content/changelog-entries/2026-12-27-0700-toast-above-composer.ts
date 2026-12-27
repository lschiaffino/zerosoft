import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-27-0700-toast-above-composer',
  date: '2026-12-27',
  title: {
    en: 'Lines and Inbox: on the phone, notices no longer cover the message box',
    es: 'Lines e Inbox: en el teléfono, los avisos ya no tapan la caja de escribir',
    pt: 'Lines e Inbox: no celular, os avisos não cobrem mais a caixa de mensagem',
  },
  items: [
    {
      product: 'groups',
      en: 'With a chat open on the phone, a notice like "Sent and closed" with its Undo now sits just above the message box instead of on top of the field and the send button.',
      es: 'Con un chat abierto en el teléfono, un aviso como "Enviado y cerrado" con su Deshacer queda justo arriba de la caja de escribir, en vez de encima del campo y del botón de mandar.',
      pt: 'Com uma conversa aberta no celular, um aviso como "Enviado e fechado" com o seu Desfazer agora fica logo acima da caixa de mensagem, e não em cima do campo e do botão de enviar.',
    },
    {
      product: 'inbox',
      en: 'The same in Inbox: notices shown while a chat is open on the phone stay above the message box.',
      es: 'Lo mismo en Inbox: los avisos que aparecen con un chat abierto en el teléfono quedan arriba de la caja de escribir.',
      pt: 'O mesmo no Inbox: os avisos que aparecem com uma conversa aberta no celular ficam acima da caixa de mensagem.',
    },
  ],
} satisfies ChangelogEntry;
