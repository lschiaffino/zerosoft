import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-12-1419-lines-waha-block',
  date: '2026-12-12',
  title: {
    en: 'Lines: block contacts on lines connected through WAHA',
    es: 'Lines: bloquear contactos en las líneas conectadas con WAHA',
    pt: 'Lines: bloquear contatos nas linhas conectadas pelo WAHA',
  },
  items: [
    {
      product: 'groups',
      en: 'Block and Unblock in the contact info and in the info of a one-to-one chat now work on lines connected through your own WAHA server too, not only on lines connected by QR on our server. If your WAHA engine cannot block, Lines says so and nothing is marked. Not tried with a real phone yet.',
      es: 'Bloquear y Desbloquear en la info del contacto y en la de un chat 1:1 ahora andan también en las líneas conectadas con tu propio servidor WAHA, no solo en las conectadas por QR en nuestro servidor. Si tu motor de WAHA no puede bloquear, Lines lo avisa y no queda nada marcado. Todavía no está probado con un teléfono real.',
      pt: 'Bloquear e Desbloquear nos dados do contato e de uma conversa 1:1 agora funcionam também nas linhas conectadas pelo seu próprio servidor WAHA, não só nas conectadas por QR no nosso servidor. Se o seu motor do WAHA não puder bloquear, o Lines avisa e nada fica marcado. Ainda não foi testado com um celular real.',
    },
  ],
} satisfies ChangelogEntry;
