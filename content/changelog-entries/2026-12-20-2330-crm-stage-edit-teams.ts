import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-20-2330-crm-stage-edit-teams',
  date: '2026-12-20',
  title: {
    en: 'CRM: choose sales teams in "Limit who edits deals in these stages"',
    es: 'CRM: elegí equipos de venta en "Limitar quién edita deals en estas etapas"',
    pt: 'CRM: escolha equipes de vendas em "Limitar quem edita deals nestas etapas"',
  },
  items: [
    {
      product: 'crm',
      en: 'In CRM › Settings › Sales › Pipeline rules, the rule that limits who edits deals or leads in chosen stages now takes sales teams as well as people. Members of a chosen team can edit, move, convert and delete records in those stages like the people on the list; everyone else can still see them. With no people or teams chosen, only owners and admins edit there.',
      es: 'En CRM › Ajustes › Ventas › Reglas de pipeline, la regla que limita quién edita deals o leads en las etapas elegidas ahora acepta equipos de venta además de personas. Los miembros de un equipo elegido editan, mueven, convierten y borran registros en esas etapas igual que las personas de la lista; los demás los siguen viendo. Sin personas ni equipos elegidos, solo owners y admins editan ahí.',
      pt: 'Em CRM › Configurações › Vendas › Regras de pipeline, a regra que limita quem edita deals ou leads nas etapas escolhidas agora aceita equipes de vendas além de pessoas. Os membros de uma equipe escolhida editam, movem, convertem e apagam registros nessas etapas como as pessoas da lista; os demais continuam vendo. Sem pessoas nem equipes escolhidas, só owners e admins editam ali.',
    },
  ],
} satisfies ChangelogEntry;
