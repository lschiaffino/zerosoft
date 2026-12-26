import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-20-crm-email-cc-signature-followup',
  date: '2026-12-20',
  title: {
    en: 'CRM: emails with Cc, Bcc and your signature, and a follow-up task in one tick',
    es: 'CRM: emails con CC, CCO y tu firma, y una tarea de seguimiento con un tilde',
    pt: 'CRM: emails com Cc, Cco e sua assinatura, e uma tarefa de acompanhamento com um clique',
  },
  items: [
    {
      product: 'crm',
      en: 'The email you write from a contact, company or deal now takes several addresses in To, plus Cc and Bcc (they show up when you ask for them, as in Gmail). The email shows on the timeline of every contact in To and Cc, with its copies listed, and Reply keeps the people who were in copy. Each person can save an email signature in CRM settings › Integrations: it goes at the end of the emails they send from a record, and one tick in the composer leaves it out of a single email.',
      es: 'El email que escribís desde un contacto, una empresa o un deal ahora acepta varias direcciones en Para, además de CC y CCO (aparecen cuando los pedís, como en Gmail). El email se ve en el timeline de cada contacto que está en Para y en CC, con sus copias a la vista, y Responder mantiene a quienes estaban en copia. Cada persona puede guardar una firma de email en Ajustes del CRM › Integraciones: va al final de los emails que manda desde una ficha, y con un tilde en el composer la sacás de un email puntual.',
      pt: 'O email que você escreve a partir de um contato, uma empresa ou um negócio agora aceita vários endereços em Para, além de Cc e Cco (aparecem quando você pede, como no Gmail). O email aparece no timeline de cada contato que está em Para e em Cc, com as cópias à vista, e Responder mantém quem estava em cópia. Cada pessoa pode salvar uma assinatura de email em Configurações do CRM › Integrações: ela vai no fim dos emails enviados de um registro, e um clique no compositor a tira de um email específico.',
    },
    {
      product: 'crm',
      en: 'When you send an email or log a call, a meeting, an email or a note, tick Create a task to follow up, as in HubSpot. Pick when (today, tomorrow, in 2 or 3 business days, in 1 or 2 weeks, in 1 or 3 months) and the task is created for you on the same record, as a call or email task when it follows one. Your last choice is remembered for the next activity.',
      es: 'Al mandar un email o registrar una llamada, una reunión, un email o una nota, tildá Crear una tarea de seguimiento, como en HubSpot. Elegís cuándo (hoy, mañana, en 2 o 3 días hábiles, en 1 o 2 semanas, en 1 o 3 meses) y la tarea queda creada a tu nombre en el mismo registro, de tipo llamada o email cuando sigue a una. Lo último que elegiste queda para la próxima actividad.',
      pt: 'Ao enviar um email ou registrar uma ligação, uma reunião, um email ou uma nota, marque Criar uma tarefa de acompanhamento, como no HubSpot. Escolha quando (hoje, amanhã, em 2 ou 3 dias úteis, em 1 ou 2 semanas, em 1 ou 3 meses) e a tarefa é criada no seu nome no mesmo registro, do tipo ligação ou email quando segue uma. Sua última escolha fica para a próxima atividade.',
    },
  ],
} satisfies ChangelogEntry;
