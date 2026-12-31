import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-26-2003-wa-catalog',
  date: '2026-12-26',
  title: {
    en: 'Lines and Inbox: a product catalog to send in a chat',
    es: 'Lines e Inbox: un catálogo de productos para mandar en un chat',
    pt: 'Lines e Inbox: um catálogo de produtos para enviar numa conversa',
  },
  items: [
    {
      product: 'groups',
      en: 'Like the WhatsApp Business catalog: in Settings › Catalog the team keeps its products with name, price, description, link and a photo. In a chat, Attach › Catalog lets you search and pick one: its photo goes to the attachment preview with the name, price, description and link as the caption, ready to review and send.',
      es: 'Como el catálogo de WhatsApp Business: en Ajustes › Catálogo el equipo guarda sus productos con nombre, precio, descripción, link y una foto. En un chat, Adjuntar › Catálogo deja buscar y elegir uno: su foto va a la vista previa de adjuntos con el nombre, el precio, la descripción y el link como pie, lista para revisar y mandar.',
      pt: 'Como o catálogo do WhatsApp Business: em Configurações › Catálogo a equipe guarda seus produtos com nome, preço, descrição, link e uma foto. Numa conversa, Anexar › Catálogo permite buscar e escolher um: a foto vai para a prévia de anexos com o nome, o preço, a descrição e o link como legenda, pronta para revisar e enviar.',
    },
    {
      product: 'inbox',
      en: 'The same in WhatsApp chats in Inbox, with a catalog that only you see (Settings › Catalog).',
      es: 'Lo mismo en los chats de WhatsApp de Inbox, con un catálogo que ves solo vos (Ajustes › Catálogo).',
      pt: 'O mesmo nas conversas de WhatsApp do Inbox, com um catálogo que só você vê (Configurações › Catálogo).',
    },
  ],
} satisfies ChangelogEntry;
