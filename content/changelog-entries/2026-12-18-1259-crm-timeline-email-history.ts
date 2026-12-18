import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-18-1259-crm-timeline-email-history',
  date: '2026-12-18',
  title: {
    en: 'CRM: the record timeline reaches every email, and its tabs count the whole history',
    es: 'CRM: el timeline de la ficha llega a todos los emails, y sus pestañas cuentan todo el historial',
    pt: 'CRM: o timeline do registro chega a todos os e-mails, e as abas contam todo o histórico',
  },
  items: [
    {
      product: 'crm',
      en: 'On contacts, companies and deals, emails used to stop at the latest 100 messages. Now the timeline shows the latest 50 email threads, each with all its messages, and Load more activity brings the next threads together with older activities, until the first email. The tab counters (Activity, Notes, Emails, Calls, Tasks, Meetings) count the whole history, not only what is on screen, and searching or filtering by person loads the rest on its own, so it also finds older activity.',
      es: 'En contactos, empresas y deals los emails llegaban hasta los últimos 100 mensajes. Ahora el timeline muestra los últimos 50 hilos de email, cada uno con todos sus mensajes, y Cargar más actividad trae los hilos siguientes junto con las actividades más viejas, hasta el primer email. Los contadores de las pestañas (Actividad, Notas, Emails, Llamadas, Tareas, Reuniones) cuentan todo el historial, no solo lo que está en pantalla, y buscar o filtrar por persona carga solo el resto, así también encuentra la actividad vieja.',
      pt: 'Em contatos, empresas e negócios os e-mails iam até as últimas 100 mensagens. Agora o timeline mostra as últimas 50 conversas de e-mail, cada uma com todas as mensagens, e Carregar mais atividade traz as conversas seguintes junto com as atividades mais antigas, até o primeiro e-mail. Os contadores das abas (Atividade, Notas, E-mails, Chamadas, Tarefas, Reuniões) contam todo o histórico, não só o que está na tela, e buscar ou filtrar por pessoa carrega o resto sozinho, então também encontra a atividade antiga.',
    },
  ],
} satisfies ChangelogEntry;
