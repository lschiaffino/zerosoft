import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-29-0045-wa-profile',
  date: '2026-12-29',
  title: {
    en: 'Lines and Inbox: edit the WhatsApp profile of a number',
    es: 'Lines e Inbox: editar el perfil de WhatsApp de un número',
    pt: 'Lines e Inbox: editar o perfil do WhatsApp de um número',
  },
  items: [
    {
      product: 'groups',
      en: 'Settings › Numbers has a WhatsApp profile button on each connected line, like Settings › Profile in WhatsApp Web. Change the photo your contacts see (it is cropped square, and you can remove it), the name and the about, each with its pencil. Enter saves, Esc leaves the edit, and the counter shows how many characters WhatsApp still allows. Changes go straight to the WhatsApp of that number.',
      es: 'Ajustes › Números tiene un botón Perfil de WhatsApp en cada línea conectada, como Ajustes › Perfil de WhatsApp Web. Cambiá la foto que ven tus contactos (se recorta cuadrada y se puede sacar), el nombre y la info, cada uno con su lápiz. Enter guarda, Esc deja la edición y la cuenta dice cuántos caracteres deja todavía WhatsApp. Los cambios van directo al WhatsApp de ese número.',
      pt: 'Ajustes › Números tem um botão Perfil do WhatsApp em cada linha conectada, como Configurações › Perfil do WhatsApp Web. Mude a foto que seus contatos veem (ela é cortada quadrada e pode ser removida), o nome e o recado, cada um com seu lápis. Enter salva, Esc sai da edição e o contador mostra quantos caracteres o WhatsApp ainda permite. As mudanças vão direto para o WhatsApp desse número.',
    },
    {
      product: 'inbox',
      en: 'The same WhatsApp profile in Settings, on the card of each connected WhatsApp number: photo, name and about.',
      es: 'El mismo perfil de WhatsApp en Ajustes, en la tarjeta de cada número de WhatsApp conectado: foto, nombre e info.',
      pt: 'O mesmo perfil do WhatsApp em Ajustes, no cartão de cada número de WhatsApp conectado: foto, nome e recado.',
    },
  ],
} satisfies ChangelogEntry;
