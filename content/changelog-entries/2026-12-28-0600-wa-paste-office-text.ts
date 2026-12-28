import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-0600-wa-paste-office-text',
  date: '2026-12-28',
  title: {
    en: 'Lines and Inbox: pasting from Excel or Word pastes the text',
    es: 'Lines e Inbox: pegar desde Excel o Word pega el texto',
    pt: 'Lines e Inbox: colar do Excel ou do Word cola o texto',
  },
  items: [
    {
      product: 'groups',
      en: 'Excel, Word, Google Docs and Numbers copy the text along with a picture of it. Pasting that into a chat attached the picture, so a price list went out as a photo. Now the text goes into the message field, ready to edit. A screenshot or a copied image is still attached as before.',
      es: 'Excel, Word, Google Docs y Numbers copian el texto junto con una imagen de lo copiado. Al pegarlo en un chat se adjuntaba la imagen, y una lista de precios salía como foto. Ahora el texto entra en el campo del mensaje, listo para editar. Una captura de pantalla o una imagen copiada se siguen adjuntando como antes.',
      pt: 'Excel, Word, Google Docs e Numbers copiam o texto junto com uma imagem do que foi copiado. Ao colar isso em uma conversa, a imagem era anexada, e uma lista de preços saía como foto. Agora o texto entra no campo da mensagem, pronto para editar. Uma captura de tela ou uma imagem copiada continuam sendo anexadas como antes.',
    },
    {
      product: 'inbox',
      en: 'In WhatsApp chats, cells or paragraphs pasted from Excel, Word or Google Docs now paste as text instead of being attached as an image.',
      es: 'En los chats de WhatsApp, las celdas o los párrafos pegados desde Excel, Word o Google Docs ahora entran como texto en vez de adjuntarse como imagen.',
      pt: 'Nas conversas do WhatsApp, células ou parágrafos colados do Excel, do Word ou do Google Docs agora entram como texto em vez de serem anexados como imagem.',
    },
  ],
} satisfies ChangelogEntry;
