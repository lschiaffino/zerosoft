import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-0515-inbox-reply-display-name',
  date: '2026-12-28',
  title: {
    en: 'Inbox: reply all skips addresses that are only in a name',
    es: 'Inbox: responder a todos ignora direcciones que solo están en un nombre',
    pt: 'Inbox: responder a todos ignora endereços que só estão em um nome',
  },
  items: [
    {
      product: 'inbox',
      en: 'When a sender or recipient shows an email address inside their name, like "Ana (ana@old.com)" <ana@new.com> or "bo@x.com via a service", reply all used to add that address too. Now the reply only goes to the real address, the one between < >.',
      es: 'Cuando alguien que escribe o recibe muestra una dirección dentro de su nombre, como "Ana (ana@viejo.com)" <ana@nuevo.com> o "bo@x.com via un servicio", responder a todos sumaba también esa dirección. Ahora la respuesta va solo a la dirección real, la que está entre < >.',
      pt: 'Quando alguém que escreve ou recebe mostra um endereço dentro do nome, como "Ana (ana@antigo.com)" <ana@novo.com> ou "bo@x.com via um serviço", responder a todos adicionava esse endereço também. Agora a resposta vai só para o endereço real, o que está entre < >.',
    },
  ],
} satisfies ChangelogEntry;
