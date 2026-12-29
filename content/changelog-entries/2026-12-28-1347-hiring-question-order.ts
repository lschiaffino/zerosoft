import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-1347-hiring-question-order',
  date: '2026-12-28',
  title: {
    en: 'Hiring: reorder the questions on the application form',
    es: 'Hiring: ordená las preguntas del formulario de postulación',
    pt: 'Hiring: ordene as perguntas do formulário de candidatura',
  },
  items: [
    {
      product: 'hiring',
      en: 'In a job\'s Application form tab, each question now has arrows to move it up or down, so you no longer have to delete and retype a question to change the order. They work with the keyboard too, and focus stays on the question you moved. After you save, candidates see the questions in that order, after their contact details and resume.',
      es: 'En la pestaña Formulario de un puesto, cada pregunta tiene flechas para subirla o bajarla, así que ya no hace falta borrarla y escribirla de nuevo para cambiar el orden. También andan con el teclado, y el foco queda en la pregunta que moviste. Al guardar, quien se postula ve las preguntas en ese orden, después de sus datos de contacto y el CV.',
      pt: 'Na aba Formulário de uma vaga, cada pergunta agora tem setas para subir ou descer, então não é mais preciso apagar e digitar a pergunta de novo para mudar a ordem. Elas funcionam também pelo teclado, e o foco fica na pergunta que você moveu. Ao salvar, quem se candidata vê as perguntas nessa ordem, depois dos dados de contato e do currículo.',
    },
  ],
} satisfies ChangelogEntry;
