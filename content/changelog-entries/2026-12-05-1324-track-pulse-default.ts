import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-05-1324-track-pulse-default',
  date: '2026-12-05',
  title: {
    en: 'Track: a default updates summary for the workspace',
    es: 'Track: un resumen de updates por defecto para el workspace',
    pt: 'Track: um resumo de updates padrão para o workspace',
  },
  items: [
    {
      product: 'track',
      en: "Workspace admins can choose how often the updates summary arrives for people who haven't picked their own: off, every morning or Monday mornings, in Track settings › Notifications. It arrives as an item in the Track Inbox, never as an email nobody asked for. Each person can still choose their own cadence, or turn it off, in Settings › Notifications.",
      es: 'Los admins del workspace pueden elegir cada cuánto llega el resumen de updates a quienes no eligieron el suyo: apagado, cada mañana o los lunes, en los ajustes de Track › Avisos. Llega como un aviso en el Inbox de Track, nunca como un email que nadie pidió. Cada persona puede seguir eligiendo su frecuencia, o apagarlo, en Ajustes › Avisos.',
      pt: 'Os admins do workspace podem escolher com que frequência o resumo de updates chega para quem não escolheu o seu: desligado, toda manhã ou às segundas, nos ajustes do Track › Avisos. Chega como um aviso na Inbox do Track, nunca como um e-mail que ninguém pediu. Cada pessoa pode continuar escolhendo sua frequência, ou desligá-lo, em Ajustes › Avisos.',
    },
  ],
} satisfies ChangelogEntry;
