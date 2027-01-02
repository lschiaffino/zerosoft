import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-01-2135-track-reaction-notices',
  date: '2027-01-01',
  title: {
    en: 'Track: know when someone reacts to your issue',
    es: 'Track: enterate cuando reaccionan a tu issue',
    pt: 'Track: saiba quando reagem ao seu issue',
  },
  items: [
    {
      product: 'track',
      en: 'When someone reacts with an emoji to an issue you created, it shows up in your inbox under Other, like in Linear. Several reactions before you read it stay in one notice with who reacted and which emoji. Your own reactions never notify you, taking a reaction back and adding it again does not repeat the notice, and unsubscribing from the issue turns it off. Email follows your Track email setting.',
      es: 'Cuando alguien reacciona con un emoji a un issue que creaste, te llega a la bandeja en Other, como en Linear. Varias reacciones antes de que lo leas quedan en un solo aviso con quién reaccionó y con qué emoji. Tus propias reacciones nunca te avisan, sacar una reacción y volver a ponerla no repite el aviso, y desuscribirte del issue lo apaga. El email sigue lo que elegiste en los avisos de Track.',
      pt: 'Quando alguém reage com um emoji a um issue que você criou, isso chega à sua caixa de entrada em Other, como no Linear. Várias reações antes de você ler ficam em um só aviso com quem reagiu e com qual emoji. Suas próprias reações nunca avisam você, tirar uma reação e pôr de novo não repete o aviso, e cancelar a inscrição no issue o desliga. O email segue o que você escolheu nos avisos do Track.',
    },
  ],
} satisfies ChangelogEntry;
