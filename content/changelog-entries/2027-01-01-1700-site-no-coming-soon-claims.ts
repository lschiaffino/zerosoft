import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-01-1700-site-no-coming-soon-claims',
  date: '2027-01-01',
  title: {
    en: 'Site: no more pointing to apps that are still coming soon',
    es: 'Sitio: ya no ofrece apps que todavía no salieron',
    pt: 'Site: não oferece mais apps que ainda não saíram',
  },
  items: [
    {
      product: 'platform',
      en: 'The API section on the home page said you could use Chat and Agents over REST, and the Lines page said an agent from Agents could answer in a chat. Both apps are still coming soon. The API section now names Forms and Sign, and the Lines page describes what Flow does with messages and tickets.',
      es: 'La sección de la API del inicio decía que podías usar Chat y Agents por REST, y la página de Lines que un agente de Agents podía responder en un chat. Las dos apps todavía no salieron. Ahora la API nombra Forms y Sign, y la página de Lines cuenta lo que hace Flow con mensajes y tickets.',
      pt: 'A seção da API no início dizia que dava para usar o Chat e o Agents por REST, e a página do Lines que um agente do Agents podia responder em um chat. Os dois apps ainda não saíram. Agora a API cita o Forms e o Sign, e a página do Lines conta o que o Flow faz com mensagens e tickets.',
    },
  ],
} satisfies ChangelogEntry;
