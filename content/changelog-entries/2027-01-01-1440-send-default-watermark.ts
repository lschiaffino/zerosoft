import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-01-1440-send-default-watermark',
  date: '2027-01-01',
  title: {
    en: 'Send: a watermark on new links by default',
    es: 'Send: watermark por defecto en los links nuevos',
    pt: 'Send: marca d\'água por padrão nos links novos',
  },
  items: [
    {
      product: 'send',
      en: 'An admin can turn on "Add a watermark to new links" in Send settings. From then on, every new link starts with the watermark (the visitor\'s email, date and time on each page), also links created through the API. Whoever creates a link can still turn it off, and existing links don\'t change.',
      es: 'Un admin puede prender "Poner watermark en los links nuevos" en los ajustes de Send. Desde ahí, cada link nuevo arranca con el watermark (el email de quien abre, la fecha y la hora en cada página), también los que se crean por la API. Quien arma un link lo puede apagar igual, y los links que ya existen no cambian.',
      pt: 'Um admin pode ligar "Colocar marca d\'água nos links novos" nos ajustes do Send. A partir daí, cada link novo começa com a marca d\'água (o email de quem abre, a data e a hora em cada página), também os criados pela API. Quem cria um link ainda pode desligar, e os links que já existem não mudam.',
    },
  ],
} satisfies ChangelogEntry;
