/**
 * Lo que hicimos para que Lines, Inbox y la app anden más rápido, con el antes y el después medidos. Lo muestra la
 * sección "Velocidad" de status.zerosoft.ai. Solo números que salieron de una medición (el PR dice cómo).
 *
 * Una entrada por cambio, la más nueva primero.
 */
export interface SpeedLogEntry {
  /** Día en que llegó a producción (UTC). */
  date: string;
  /** Número del pull request en github.com/lschiaffino/zerosoft. */
  pr: number;
  title: { en: string; es: string; pt: string };
  before: string;
  after: string;
}

export const SPEED_LOG: SpeedLogEntry[] = [
  {
    date: '2026-12-15',
    pr: 1390,
    title: {
      en: 'Lines and Inbox: less JavaScript to open a chat (emoji panel, attachment preview, message info and photo viewer load when needed)',
      es: 'Lines e Inbox: menos JavaScript para abrir un chat (el panel de emojis, la vista previa de adjuntos, la info de un mensaje y el visor de fotos se cargan cuando hacen falta)',
      pt: 'Lines e Inbox: menos JavaScript para abrir uma conversa (o painel de emojis, a prévia de anexos, a info de uma mensagem e o visualizador de fotos carregam quando precisa)',
    },
    before: '388 kB',
    after: '372 kB',
  },
  {
    date: '2026-12-15',
    pr: 1388,
    title: {
      en: 'Inbox: the open chat answers "nothing changed" without rebuilding it (sequential database round trips per refresh)',
      es: 'Inbox: el chat abierto responde "sin cambios" sin volver a armarlo (idas en serie a la base por relectura)',
      pt: 'Inbox: a conversa aberta responde "sem mudanças" sem montá-la de novo (idas em série ao banco por releitura)',
    },
    before: '7',
    after: '2',
  },
  {
    date: '2026-12-15',
    pr: 1357,
    title: {
      en: 'Lines: opening a chat waits on 5 database round trips instead of 17',
      es: 'Lines: abrir un chat espera 5 idas a la base en vez de 17',
      pt: 'Lines: abrir uma conversa espera 5 idas ao banco em vez de 17',
    },
    before: '346 ms',
    after: '106 ms',
  },
  {
    date: '2026-12-15',
    pr: 1357,
    title: {
      en: 'Lines: the chat list refresh every 5 seconds',
      es: 'Lines: la lista de chats que se actualiza cada 5 segundos',
      pt: 'Lines: a lista de conversas que se atualiza a cada 5 segundos',
    },
    before: '253 ms',
    after: '101 ms',
  },
  {
    date: '2026-12-09',
    pr: 1154,
    title: {
      en: 'Inbox: opening a group chat waits on 6 database round trips instead of 20',
      es: 'Inbox: abrir un grupo espera 6 idas a la base en vez de 20',
      pt: 'Inbox: abrir um grupo espera 6 idas ao banco em vez de 20',
    },
    before: '20',
    after: '6',
  },
  {
    date: '2026-12-09',
    pr: 1154,
    title: {
      en: 'Inbox: loading a page of messages of a quiet chat from a busy account',
      es: 'Inbox: traer una página de mensajes de un chat tranquilo en una cuenta con mucho movimiento',
      pt: 'Inbox: trazer uma página de mensagens de uma conversa calma numa conta com muito movimento',
    },
    before: '37 ms',
    after: '4 ms',
  },
];
