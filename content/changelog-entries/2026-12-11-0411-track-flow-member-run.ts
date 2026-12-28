import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-11-0411-track-flow-member-run',
  date: '2026-12-11',
  title: {
    en: 'Track: members can run the flows an admin allows',
    es: 'Track: los miembros pueden correr los flows que un admin permite',
    pt: 'Track: membros podem rodar os flows que um admin permite',
  },
  items: [
    {
      product: 'track',
      en: 'In a flow settings, an admin can turn on "Members can run it from Track". Workspace members who are not admins then see that flow in ⌘K › Run flow… on the issues they pick, and only those flows. The run uses the access of the person who starts it, and Track guests cannot run flows.',
      es: 'En los ajustes de un flow, un admin puede prender "Los miembros lo pueden correr desde Track". Los miembros del workspace que no son admins ven ese flow en ⌘K › Correr flow… sobre los issues que eligen, y solo esos flows. La corrida usa el acceso de quien la arranca, y los invitados de Track no pueden correr flows.',
      pt: 'Nas configurações de um flow, um admin pode ativar "Membros podem rodar pelo Track". Os membros do workspace que não são admins passam a ver esse flow em ⌘K › Rodar flow… nos issues que escolhem, e só esses flows. A execução usa o acesso de quem a inicia, e os convidados do Track não podem rodar flows.',
    },
  ],
} satisfies ChangelogEntry;
