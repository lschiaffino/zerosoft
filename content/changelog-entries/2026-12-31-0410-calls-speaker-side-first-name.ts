import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-0410-calls-speaker-side-first-name',
  date: '2026-12-31',
  title: {
    en: 'Calls: a customer with a teammate’s first name counts as a customer',
    es: 'Calls: un cliente con el mismo nombre de pila que alguien del equipo cuenta como cliente',
    pt: 'Calls: um cliente com o mesmo primeiro nome de alguém da equipe conta como cliente',
  },
  items: [
    {
      product: 'calls',
      en: 'In a call, a customer named "Juan Pérez" no longer counts as your team just because a teammate is called "Juan García". Before, a shared first name was enough, which changed the talk ratio, the longest monologue and the trackers set to team or customer. A first name alone ("Juan"), "Juan (you)" or a name with an extra surname still counts as your teammate. New calls only; you can still change a speaker’s side by hand.',
      es: 'En una llamada, un cliente que se llama "Juan Pérez" ya no cuenta como tu equipo solo porque alguien del equipo se llama "Juan García". Antes alcanzaba con el nombre de pila, y eso cambiaba la proporción de habla, el monólogo más largo y los trackers del equipo o del cliente. El nombre de pila solo ("Juan"), "Juan (vos)" o un nombre con un apellido de más siguen contando como tu compañero. Vale para las llamadas nuevas; el lado de cada hablante se sigue pudiendo cambiar a mano.',
      pt: 'Numa chamada, um cliente chamado "Juan Pérez" não conta mais como sua equipe só porque alguém da equipe se chama "Juan García". Antes bastava o primeiro nome, e isso mudava a proporção de fala, o monólogo mais longo e os trackers da equipe ou do cliente. O primeiro nome sozinho ("Juan"), "Juan (você)" ou um nome com um sobrenome a mais continuam contando como seu colega. Vale para as chamadas novas; o lado de cada pessoa ainda pode ser trocado à mão.',
    },
  ],
} satisfies ChangelogEntry;
