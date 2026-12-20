import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-20-1230-forms-blocked-weekdays',
  date: '2026-12-20',
  title: {
    en: 'Forms: block weekends or any weekday in a Date question',
    es: 'Forms: bloqueá los fines de semana o cualquier día en una pregunta de fecha',
    pt: 'Forms: bloqueie fins de semana ou qualquer dia da semana em uma pergunta de data',
  },
  items: [
    {
      product: 'forms',
      en: 'A Date question can now exclude days of the week, for example Saturday and Sunday for a delivery or appointment form. Pick them under "Days not accepted" in the question settings. If someone sends one of those days, the form asks for another date, and the check also runs on the server.',
      es: 'Una pregunta de fecha ahora puede excluir días de la semana, por ejemplo sábado y domingo en un formulario de entregas o turnos. Elegilos en "Días que no se aceptan" en los ajustes de la pregunta. Si alguien envía uno de esos días, el formulario le pide otra fecha, y la comprobación también se hace en el servidor.',
      pt: 'Uma pergunta de data agora pode excluir dias da semana, por exemplo sábado e domingo em um formulário de entregas ou agendamentos. Escolha-os em "Dias não aceitos" nas configurações da pergunta. Se alguém enviar um desses dias, o formulário pede outra data, e a verificação também roda no servidor.',
    },
  ],
} satisfies ChangelogEntry;
