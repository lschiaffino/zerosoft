import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-12-0214-crm-bcc-deal',
  date: '2026-12-12',
  title: {
    en: 'CRM: emails logged with your BCC address go to the contact\'s open deal',
    es: 'CRM: los emails registrados con tu dirección BCC van al negocio abierto del contacto',
    pt: 'CRM: os emails registrados com seu endereço BCC vão para o negócio aberto do contato',
  },
  items: [
    {
      product: 'crm',
      en: 'An email logged through the BCC or forwarding address is now associated with the contact\'s most recent open deal, as in HubSpot, so it counts as activity on that deal. Only deals the person who logs it can see are used. Admins can turn it off in CRM settings › Integrations, next to the BCC address, by choosing "No deal".',
      es: 'Un email registrado con la dirección BCC o de reenvío ahora se asocia al negocio abierto más reciente del contacto, como en HubSpot, así cuenta como actividad de ese negocio. Solo se usan negocios que ve quien lo registra. Los admins lo pueden apagar en Ajustes del CRM › Integraciones, junto a la dirección BCC, eligiendo "Ningún negocio".',
      pt: 'Um email registrado pelo endereço BCC ou de encaminhamento agora é associado ao negócio aberto mais recente do contato, como no HubSpot, e conta como atividade desse negócio. Só são usados negócios que quem o registra vê. Os admins podem desligar em Configurações do CRM › Integrações, ao lado do endereço BCC, escolhendo "Nenhum negócio".',
    },
  ],
} satisfies ChangelogEntry;
