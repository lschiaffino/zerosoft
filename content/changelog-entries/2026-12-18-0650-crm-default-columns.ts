import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-18-0650-crm-default-columns',
  date: '2026-12-18',
  title: {
    en: 'CRM: contacts, companies and deals open with the same columns as HubSpot',
    es: 'CRM: contactos, empresas y deals abren con las mismas columnas que HubSpot',
    pt: 'CRM: contatos, empresas e negócios abrem com as mesmas colunas do HubSpot',
  },
  items: [
    {
      product: 'crm',
      en: 'If you have not picked columns, the lists now open with the ones HubSpot shows, in its order. Contacts: name, email, phone, owner, company, last activity, lead status and created. Companies: name, owner, created, phone, last activity, location and industry. Deals: name, stage, close date, owner and amount. Lifecycle stage, tags, domain, priority and the rest are still in Edit columns, and the columns you already chose, or the ones a saved view has, stay as they were. Reset in Edit columns goes back to these.',
      es: 'Si no elegiste columnas, los listados ahora abren con las que muestra HubSpot, en su orden. Contactos: nombre, email, teléfono, responsable, empresa, última actividad, estado del lead y creación. Empresas: nombre, responsable, creación, teléfono, última actividad, ubicación e industria. Deals: nombre, etapa, fecha de cierre, responsable y monto. Lifecycle stage, tags, dominio, prioridad y el resto siguen en Editar columnas, y las columnas que ya elegiste, o las de una vista guardada, quedan como estaban. Restablecer en Editar columnas vuelve a estas.',
      pt: 'Se você não escolheu colunas, as listagens agora abrem com as que o HubSpot mostra, na sua ordem. Contatos: nome, email, telefone, responsável, empresa, última atividade, status do lead e criação. Empresas: nome, responsável, criação, telefone, última atividade, localização e setor. Negócios: nome, etapa, data de fechamento, responsável e valor. Lifecycle stage, tags, domínio, prioridade e o resto continuam em Editar colunas, e as colunas que você já escolheu, ou as de uma visualização salva, ficam como estavam. Restaurar em Editar colunas volta a estas.',
    },
  ],
} satisfies ChangelogEntry;
