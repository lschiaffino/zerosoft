import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-17-0909-crm-app-cards',
  date: '2026-12-17',
  title: {
    en: 'CRM: app cards on record pages',
    es: 'CRM: tarjetas de app en las fichas',
    pt: 'CRM: cartões de app nas páginas de registro',
  },
  items: [
    {
      product: 'crm',
      en: 'Admins can add an app card to contact, company, deal, lead and custom object pages, like the app cards in HubSpot: give it a name and the data URL of your own system in Settings › Data › Record page. When someone opens a record, the CRM calls that URL with the record type and id, the person and a few properties, signed with the card secret, and shows the items, properties, links and main action the app sends back. The response uses the HubSpot CRM card format, so a backend built for HubSpot needs few changes. If the app is slow or answers with an error, the card says so and can try again.',
      es: 'Los admins pueden sumar una tarjeta de app a las fichas de contactos, empresas, deals, leads y objetos propios, como las app cards de HubSpot: le ponen un nombre y la URL de datos de su propio sistema en Ajustes › Datos › Ficha de registro. Cuando alguien abre un registro, el CRM llama a esa URL con el tipo y el id del registro, la persona y algunas propiedades, firmada con el secreto de la tarjeta, y muestra los ítems, propiedades, links y la acción principal que devuelve la app. La respuesta usa el formato de las CRM cards de HubSpot, así que un backend hecho para HubSpot necesita pocos cambios. Si la app tarda o contesta con un error, la tarjeta lo dice y deja reintentar.',
      pt: 'Os admins podem adicionar um cartão de app às páginas de contatos, empresas, negócios, leads e objetos personalizados, como os app cards do HubSpot: dão um nome e a URL de dados do próprio sistema em Configurações › Dados › Página do registro. Quando alguém abre um registro, o CRM chama essa URL com o tipo e o id do registro, a pessoa e algumas propriedades, assinada com o segredo do cartão, e mostra os itens, propriedades, links e a ação principal que o app devolve. A resposta usa o formato dos CRM cards do HubSpot, então um backend feito para o HubSpot precisa de poucas mudanças. Se o app demora ou responde com erro, o cartão avisa e deixa tentar de novo.',
    },
  ],
} satisfies ChangelogEntry;
