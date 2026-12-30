import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-30-0530-forms-number-separators',
  date: '2026-12-30',
  title: {
    en: 'Forms: number answers understand thousands separators',
    es: 'Forms: las respuestas de número entienden los separadores de miles',
    pt: 'Forms: respostas de número entendem separadores de milhar',
  },
  items: [
    {
      product: 'forms',
      en: 'A number question used to save "1.500" as 1.5 and reject "1.500,50" or "1,500,000". Now "1.500,50" and "1,500.50" both save 1500.5, "1.500.000" saves 1500000, and spaces between digit groups are fine. A single separator before three digits follows the language the person answers in: "1.500" is 1500 in Spanish and Portuguese, and "1,500" is 1500 in English. Minimum and maximum are checked against the full amount.',
      es: 'Una pregunta de número guardaba "1.500" como 1,5 y rechazaba "1.500,50" o "1,500,000". Ahora "1.500,50" y "1,500.50" guardan 1500,5, "1.500.000" guarda 1500000 y los espacios entre grupos de cifras también valen. Un solo separador antes de tres cifras sigue el idioma en que se responde: "1.500" es 1500 en español y portugués, y "1,500" es 1500 en inglés. El mínimo y el máximo se controlan contra el monto completo.',
      pt: 'Uma pergunta de número salvava "1.500" como 1,5 e recusava "1.500,50" ou "1,500,000". Agora "1.500,50" e "1,500.50" salvam 1500,5, "1.500.000" salva 1500000 e espaços entre grupos de dígitos também valem. Um único separador antes de três dígitos segue o idioma da resposta: "1.500" é 1500 em espanhol e português, e "1,500" é 1500 em inglês. O mínimo e o máximo são verificados contra o valor completo.',
    },
  ],
} satisfies ChangelogEntry;
