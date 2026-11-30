import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-track-email-intake',
  date: '2026-11-29',
  title: {
    en: 'Track: create issues by email',
    es: 'Track: issues por email',
    pt: 'Track: issues por e-mail',
  },
  items: [
    {
      product: 'track',
      en: 'Each team can have email addresses that turn emails into issues, like creating issues via email in Linear. Anyone can write to them, no account needed: the subject is the title, the message is the description with a line saying who sent it, and attachments are added to the issue. When the team uses triage the issue waits there, marked as coming from email, and triage rules can match that source. An address can have a template, whose status, priority, assignee, labels and estimate apply to each issue. Replies to an email that already created an issue don\'t create another one, automatic replies and bounces are ignored, and the sender never gets an email back. Team owners and admins create the addresses in team settings › Triage, turn them on or off and get a new address when one leaks; everyone in the team can copy them.',
      es: 'Cada team puede tener direcciones de email que convierten emails en issues, como crear issues por email en Linear. Cualquiera puede escribirles, sin cuenta: el asunto es el título, el mensaje es la descripción con una línea que dice quién lo mandó, y los adjuntos se suman al issue. Si el team usa triage, el issue espera ahí marcado como llegado por email, y las reglas de triage pueden filtrar por ese origen. Una dirección puede tener una plantilla, cuyo estado, prioridad, asignado, etiquetas y estimación se aplican a cada issue. Las respuestas a un email que ya creó un issue no crean otro, las respuestas automáticas y los rebotes se ignoran, y a quien escribe nunca le llega un email de vuelta. Los dueños del team y los admins crean las direcciones en los ajustes del team › Triage, las prenden o apagan y generan una nueva si una se filtra; todo el team puede copiarlas.',
      pt: 'Cada team pode ter endereços de e-mail que transformam e-mails em issues, como criar issues por e-mail no Linear. Qualquer pessoa pode escrever para eles, sem conta: o assunto é o título, a mensagem é a descrição com uma linha dizendo quem enviou, e os anexos vão para o issue. Se o team usa triagem, o issue espera lá marcado como vindo de e-mail, e as regras de triagem podem filtrar por essa origem. Um endereço pode ter um modelo, cujo status, prioridade, responsável, etiquetas e estimativa se aplicam a cada issue. Respostas a um e-mail que já criou um issue não criam outro, respostas automáticas e devoluções são ignoradas, e quem escreve nunca recebe um e-mail de volta. Os donos do team e os admins criam os endereços nas configurações do team › Triagem, ligam ou desligam e geram um novo se um vazar; todo o team pode copiá-los.',
    },
  ],
} satisfies ChangelogEntry;
