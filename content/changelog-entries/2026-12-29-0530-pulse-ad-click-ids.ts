import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-29-0530-pulse-ad-click-ids',
  date: '2026-12-29',
  title: {
    en: 'Pulse: ad click IDs and your own campaign parameters on every event',
    es: 'Pulse: IDs de clic de anuncios y tus propios parámetros de campaña en cada evento',
    pt: 'Pulse: IDs de clique de anúncios e seus próprios parâmetros de campanha em cada evento',
  },
  items: [
    {
      product: 'pulse',
      en: 'Besides UTM, the snippet now saves the click IDs that ad networks add to the URL (gclid, fbclid, msclkid, ttclid, li_fat_id and others) as properties of each event, so you can filter or break down by them. For your own parameters, such as ?ref= or ?promo=, list them in init: zs.push([\'init\', key, { custom_campaign_params: [\'ref\', \'promo\'] }]).',
      es: 'Además de los UTM, el snippet ahora guarda como propiedades de cada evento los IDs de clic que las redes de anuncios agregan a la URL (gclid, fbclid, msclkid, ttclid, li_fat_id y otros), así podés filtrar o desglosar por ellos. Para tus propios parámetros, como ?ref= o ?promo=, listalos en el init: zs.push([\'init\', key, { custom_campaign_params: [\'ref\', \'promo\'] }]).',
      pt: 'Além dos UTM, o snippet agora salva como propriedades de cada evento os IDs de clique que as redes de anúncios adicionam à URL (gclid, fbclid, msclkid, ttclid, li_fat_id e outros), para você filtrar ou detalhar por eles. Para seus próprios parâmetros, como ?ref= ou ?promo=, liste-os no init: zs.push([\'init\', key, { custom_campaign_params: [\'ref\', \'promo\'] }]).',
    },
  ],
} satisfies ChangelogEntry;
