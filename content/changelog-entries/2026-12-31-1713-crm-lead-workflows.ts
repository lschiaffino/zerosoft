import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-crm-lead-workflows',
  date: '2026-12-31',
  title: {
    en: 'CRM: workflows for leads',
    es: 'CRM: workflows para leads',
    pt: 'CRM: workflows para leads',
  },
  items: [
    {
      product: 'crm',
      en: 'Workflows can now start from a lead, like lead-based workflows in HubSpot: when a lead is created, a property changes (optionally to a value), it moves to a lead stage, it is qualified (also when you convert it to a deal) or it is disqualified. Filters and if/then branches can look at the lead’s properties and lead lists. Actions can change a lead property (name, source, owner, stage or a custom property), rotate the lead owner, notify the owner with a link to the lead, add tasks and notes to the lead and its contact, add or remove the lead from a lead list, and use {{lead.name}} in texts. The lead page shows the workflows the lead entered.',
      es: 'Los workflows ahora pueden arrancar desde un lead, como los workflows de leads de HubSpot: cuando un lead se crea, cambia una propiedad (si querés, a un valor), pasa a una etapa de leads, se califica (también al convertirlo en deal) o se descalifica. Los filtros y las ramas si/si no pueden mirar las propiedades del lead y las listas de leads. Las acciones pueden cambiar una propiedad del lead (nombre, origen, owner, etapa o una propiedad propia), rotar su owner, avisarle al owner con un link al lead, colgar tareas y notas del lead y de su contacto, agregarlo o sacarlo de una lista de leads y usar {{lead.name}} en los textos. La ficha del lead muestra los workflows en los que entró.',
      pt: 'Os workflows agora podem começar a partir de um lead, como os workflows de leads do HubSpot: quando um lead é criado, muda uma propriedade (se quiser, para um valor), passa para uma etapa de leads, é qualificado (também ao convertê-lo em negócio) ou é desqualificado. Os filtros e as ramificações se/então podem olhar as propriedades do lead e as listas de leads. As ações podem mudar uma propriedade do lead (nome, origem, proprietário, etapa ou uma propriedade própria), fazer rodízio do proprietário, avisar o proprietário com um link para o lead, pendurar tarefas e notas no lead e no seu contato, adicioná-lo ou tirá-lo de uma lista de leads e usar {{lead.name}} nos textos. A ficha do lead mostra os workflows em que ele entrou.',
    },
  ],
} satisfies ChangelogEntry;
