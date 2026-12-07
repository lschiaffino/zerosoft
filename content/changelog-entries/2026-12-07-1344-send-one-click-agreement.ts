import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-07-1344-send-one-click-agreement',
  date: '2026-12-07',
  title: {
    en: 'Send: a one-click agreement before viewing',
    es: 'Send: un acuerdo de un clic antes de ver',
    pt: 'Send: um acordo de um clique antes de ver',
  },
  items: [
    {
      product: 'send',
      en: 'A link can ask people to accept a short agreement, like a confidentiality clause, before they see anything. Write the text in the link settings (up to 5,000 characters). The person enters their email, reads the text and clicks "I agree". No Sign template needed.',
      es: 'Un link puede pedir que la persona acepte un acuerdo corto, como una cláusula de confidencialidad, antes de ver nada. El texto se escribe en las reglas del link (hasta 5.000 caracteres). La persona deja su email, lee el texto y toca "Acepto". No hace falta una plantilla de Sign.',
      pt: 'Um link pode pedir que a pessoa aceite um acordo curto, como uma cláusula de confidencialidade, antes de ver qualquer coisa. O texto é escrito nas regras do link (até 5.000 caracteres). A pessoa informa o email, lê o texto e toca em "Aceito". Não precisa de um modelo do Sign.',
    },
    {
      product: 'send',
      en: 'Who agreed and when shows on each visitor in the activity tab and in the visits CSV (agreed_at column). Changing the text, or entering another email, asks for the agreement again.',
      es: 'Quién aceptó y cuándo aparece en cada persona de la pestaña de actividad y en el CSV de visitas (columna agreed_at). Cambiar el texto, o escribir otro email, vuelve a pedir el acuerdo.',
      pt: 'Quem aceitou e quando aparece em cada pessoa da aba de atividade e no CSV de visitas (coluna agreed_at). Mudar o texto, ou digitar outro email, pede o acordo de novo.',
    },
  ],
} satisfies ChangelogEntry;
