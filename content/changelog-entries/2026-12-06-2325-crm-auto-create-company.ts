import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-06-crm-auto-create-company',
  date: '2026-12-06',
  title: {
    en: 'CRM: companies created from contact emails, like HubSpot',
    es: 'CRM: empresas creadas desde el email de los contactos, como en HubSpot',
    pt: 'CRM: empresas criadas a partir do email dos contatos, como no HubSpot',
  },
  items: [
    {
      product: 'crm',
      en: 'Admins can turn on Create and associate companies with contacts in CRM Settings › Data. From then on, a contact created with a work email, or whose email changes, gets a company with that domain when there is none yet: named after the domain, owned by the contact owner and associated with the contact. It works for contacts added by hand, through the API, imports, forms and integrations. Personal mail domains such as Gmail or Outlook are skipped, and a domain that already has a company links to it as before. The setting starts off.',
      es: 'Los admins pueden prender Crear y asociar empresas con los contactos en Ajustes del CRM › Datos. Desde ahí, un contacto creado con un email de trabajo, o al que le cambia el email, tiene una empresa con ese dominio cuando todavía no hay ninguna: con el nombre del dominio, el owner del contacto y asociada al contacto. Vale para contactos cargados a mano, por la API, importaciones, formularios e integraciones. Los dominios de correo personal como Gmail u Outlook no cuentan, y un dominio que ya tiene empresa se vincula a ella como antes. El ajuste empieza apagado.',
      pt: 'Os admins podem ligar Criar e associar empresas aos contatos em Configurações do CRM › Dados. A partir daí, um contato criado com um email de trabalho, ou cujo email muda, ganha uma empresa com esse domínio quando ainda não existe nenhuma: com o nome do domínio, o responsável do contato e associada ao contato. Vale para contatos adicionados à mão, pela API, importações, formulários e integrações. Domínios de email pessoal como Gmail ou Outlook não contam, e um domínio que já tem empresa é vinculado a ela como antes. A configuração começa desligada.',
    },
  ],
} satisfies ChangelogEntry;
