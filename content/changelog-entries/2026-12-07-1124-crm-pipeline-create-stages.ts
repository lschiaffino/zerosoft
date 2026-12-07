import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-07-crm-pipeline-create-stages',
  date: '2026-12-07',
  title: {
    en: 'CRM: choose the stages where new deals can be created',
    es: 'CRM: elegí en qué etapas se pueden crear deals nuevos',
    pt: 'CRM: escolha em quais etapas novos deals podem ser criados',
  },
  items: [
    {
      product: 'crm',
      en: 'Pipeline rules in CRM Settings › Sales have a third rule, as in HubSpot: create deals only in the stages you choose. Members then can only pick those stages in the create form and when converting a lead, the board offers "Add deal" only in those columns, and the assistant proposes one of them. Owners and admins, workflows, the API and imports can still create deals in any stage. If the chosen stages are deleted, the rule turns itself off instead of leaving the pipeline with nowhere to create deals.',
      es: 'Las reglas de pipeline en Ajustes del CRM › Ventas suman una tercera, como en HubSpot: crear deals solo en las etapas que elijas. Desde ahí los miembros solo pueden elegir esas etapas en el formulario de alta y al convertir un lead, el board ofrece "Agregar deal" solo en esas columnas, y el asistente propone una de ellas. Owners y admins, los workflows, la API y las importaciones siguen creando deals en cualquier etapa. Si se borran las etapas elegidas, la regla se apaga sola en vez de dejar al pipeline sin dónde crear deals.',
      pt: 'As regras de pipeline em Configurações do CRM › Vendas ganham uma terceira, como no HubSpot: criar deals só nas etapas que você escolher. A partir daí os membros só podem escolher essas etapas no formulário de criação e ao converter um lead, o quadro oferece "Adicionar negócio" só nessas colunas, e o assistente propõe uma delas. Owners e admins, os workflows, a API e as importações continuam criando deals em qualquer etapa. Se as etapas escolhidas forem apagadas, a regra se desliga sozinha em vez de deixar o pipeline sem onde criar deals.',
    },
  ],
} satisfies ChangelogEntry;
