import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-13-1222-crm-notify-settings',
  date: '2026-12-13',
  title: {
    en: 'CRM: choose which notifications you get, and where',
    es: 'CRM: elegí qué avisos te llegan y por dónde',
    pt: 'CRM: escolha quais avisos você recebe e por onde',
  },
  items: [
    {
      product: 'crm',
      en: 'CRM settings has a new Notifications tab. For each event (a record assigned to you, a mention, a task due, a form submission, a quote accepted or paid, an approval, a document opened, a sequence paused, activity on a record you follow) you choose whether it reaches your notification inbox, your email, or both. Each person sets their own. When someone makes you the owner of a contact, company or deal, you now get notified. Settings › Notifications links to the new tab.',
      es: 'Los ajustes del CRM tienen una pestaña nueva, Avisos. Para cada evento (te asignan un registro, te mencionan, vence una tarea, llega un formulario, aceptan o pagan una cotización, una aprobación, abren un documento, se pausa una secuencia, actividad en un registro que seguís) elegís si te llega a la bandeja de avisos, al email o a los dos. Cada persona elige los suyos. Cuando alguien te hace responsable de un contacto, una empresa o un deal, ahora te llega un aviso. Ajustes › Avisos lleva a la pestaña nueva.',
      pt: 'As configurações do CRM têm uma aba nova, Avisos. Para cada evento (um registro atribuído a você, uma menção, uma tarefa que vence, um formulário recebido, uma cotação aceita ou paga, uma aprovação, um documento aberto, uma sequência pausada, atividade num registro que você segue) você escolhe se ele chega à sua caixa de avisos, ao seu email ou aos dois. Cada pessoa escolhe os seus. Quando alguém torna você responsável por um contato, uma empresa ou um negócio, agora você recebe um aviso. Configurações › Avisos leva à aba nova.',
    },
  ],
} satisfies ChangelogEntry;
